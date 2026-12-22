/**
 * command.ts — `/skill-latch` 与启动体检的文案与判据。
 *
 * ## 为什么命令只发一段提示词
 * 配置是**判断**不是表单：哪些说法算"要写论文"、这个团队怎么称呼某件事，只有用户知道。
 * `add writing 论文` 这种参数解析等于把判断塞进命令行，而且要用户先背一套语法。所以命令只做
 * 一件事：把「配置在哪、现在缺什么、按什么规矩写」交给模型，让它去读现场、问用户、改文件。
 *
 * 配置好的时候模型完全无感：没有工具、没有注入、没有常驻规则——`/skill-latch` 是用户主动
 * 要求"再调一下"时才走的路。
 *
 * ## 为什么单独一个文件
 * 纯字符串 + 纯判据，不碰钩子、不碰 `pi`，测试不必拉起扩展。`index.ts` 只负责把
 * `skills` / `triggers` / `noName` 的当前值注进来。
 */

import { sep } from "node:path";

import { auditSkills, findOrphanTriggerKeys } from "./lib/trigger-audit.ts";
import { skillDirName, type SkillRef, type TriggerMap } from "./lib/suggest.ts";

export interface CommandDeps {
	/** 已加载的技能（`before_agent_start` 之后才有值）。 */
	skills: () => readonly SkillRef[];
	triggers: () => TriggerMap;
	noName: () => ReadonlySet<string>;
	/** 生效的配置文件路径（`configFile()`）。 */
	configPath: () => string;
	/** 用户自己那份配置在不在（在 → 调整任务，不在 → 初始化任务）。 */
	hasUserConfig: () => boolean;
	/** 用户向文档：README 的配置一节。 */
	readmePath: string;
}

/** 一个技能都没配词时最多列几个：再多模型也读不动。 */
const MAX_LISTED = 24;

function skillName(skill: SkillRef): string {
	return (skill.name || skillDirName(skill.filePath)).trim();
}

/** 还没配手写词、只能靠名字兜底的技能（含"名字太短连兜底都没有"的）。 */
export function unconfiguredSkills(deps: CommandDeps): string[] {
	const audits = auditSkills({ skills: deps.skills(), triggers: deps.triggers(), noName: deps.noName() });
	return audits.filter((audit) => audit.tier === "warn" || audit.tier === "error").map((audit) => audit.display);
}

export interface WarningProblems {
	/** 生效词表与已装技能完全对不上（或用户还没配过）。 */
	configMismatch?: boolean;
	/** `settings.json` 里写了 billion-context（或旧名）条目，但它指向的目录不存在。 */
	bcpBroken?: boolean;
}

/** 启动时那一句话：先说哪些技能还没有触发词，再分项说真实存在的问题。健康时返回 `undefined`。
 *
 *  为什么把名字带上：只说"有问题"的话，用户进了 `/skill-latch` 才知道是谁；而
 *  装个新技能就多一个没配词的名字，这是最常见的状态，值得占一行。
 *
 *  bcp（billion-context）没装不算问题：它只是可选的折叠增强，换用别的上下文管理扩展或只用
 *  按需技能通道都正常。只有 `packages` 里明确写了它、目录却不在时才报，并且单独说明原因，
 *  不再把它和词表错位混成一句。
 *
 *  不带 `Warning：` 前缀：pi 按 level 渲染时自己会加（`Warning: skill-latch: …`）。
 */
export function warningLine(missing: readonly string[], problems: WarningProblems = {}): string | undefined {
	const parts: string[] = [];
	if (missing.length > 0) {
		const listed = missing.slice(0, MAX_LISTED).join("、") + (missing.length > MAX_LISTED ? " 等" : "");
		parts.push(`${missing.length} 个技能还没有触发词（${listed}）`);
	}
	if (problems.configMismatch) parts.push("触发词表与已装技能对不上");
	if (problems.bcpBroken) parts.push("settings.json 里的 billion-context 条目指向的目录不存在");
	if (parts.length === 0) return undefined;
	const action = missing.length > 0 || problems.configMismatch ? "，请执行/skill-latch" : "；请修正或移除该条目";
	return `skill-latch: ${parts.join("；")}${action}`;
}

/** 展示用路径：统一成当前平台的分隔符。
 *  模型要拿这个字符串去 `read`；`E:/a/b` 与 `E:\a\b` 混着出现时，它在后面拼路径容易拼错。 */
export function displayPath(path: string): string {
	return sep === "\\" ? path.replace(/\//g, "\\") : path;
}

/** 每个技能后面挂上收了几个词；配成静音（`[]`）的标出来。 */
function skillLine(installed: string[], triggers: TriggerMap): string {
	const parts = installed.slice(0, MAX_LISTED).map((name) => {
		const words = triggers[name];
		if (words === undefined) return `${name}(0)`;
		return words.length === 0 ? `${name}(静音)` : `${name}(${words.length})`;
	});
	return parts.join(" · ") + (installed.length > MAX_LISTED ? " 等" : "");
}

/**
 * 给模型的配置提示词：它自己会读文件、问用户、写盘。
 *
 * 两种任务分开：没配置时是**初始化**（拟表、确认、写入），有配置时是**修复/调整**（先查 bcp
 * 顺序，再问这次改哪块）。具体写法在 README 里，模型写到那一步会去读；提示词里再抄一份只
 * 会过期。
 */
export function buildConfigPrompt(deps: CommandDeps): string {
	const installed = [...new Set(deps.skills().map(skillName).filter(Boolean))].sort();
	if (installed.length === 0) {
		return "这是 skill-latch 的配置任务，但现在一个技能都没加载到——先告诉我这条，别往下编。";
	}
	const missing = unconfiguredSkills(deps);
	const bcp =
		"1. 查本机有没有装 billion-context（bcp）这类管理上下文的扩展。装了的话，packages 数组里本包必须在它前面（更靠前 = 先加载），否则 skill-latch 失效";

	if (!deps.hasUserConfig()) {
		return [
			"这是 skill-latch 的初始化任务。按三步做完再动手：",
			"",
			`${bcp}——顺序不对先调整。`,
			"2. 读配置规则：" + displayPath(deps.readmePath),
			"   已装技能 " + installed.length + " 个：" + skillLine(installed, deps.triggers()),
			"   给每个技能拟触发词（需要联动的配 companion），先告诉我准备怎么配、哪里拿不准，等我确认。",
			"3. 我确认后写进：" + displayPath(deps.configPath()),
			"",
			"改完提醒我 /reload。",
		].join("\n");
	}

	return [
		"这是 skill-latch 的修复/调整任务。按三步做完再动手：",
		"",
		`${bcp}。`,
		"2. 现场：",
		"   配置文件：" + displayPath(deps.configPath()),
		"   规则文档：" + displayPath(deps.readmePath),
		"   已装技能 " + installed.length + " 个：" + skillLine(installed, deps.triggers()),
		missing.length === 0
			? "   状态：全部已配。"
			: `   状态：还有 ${missing.length} 个没配——${missing.slice(0, MAX_LISTED).join("、")}${missing.length > MAX_LISTED ? " 等" : ""}`,
		"3. 先查本机的扩展注册顺序：有问题就修好，并告诉我「本次修复完成」；没问题就读配置规则，问我这次想调整哪块，照我说的改。",
		"",
		"改完提醒我 /reload。",
	].join("\n");
}

/**
 * 词表与已装技能完全对不上——体检最该报的那种。
 *
 * 配置文件存在时不再拦（哪怕是空表）：那是用户自己写的，等于表态"我知道我在干什么"。
 */
export function configUnusable(deps: CommandDeps, configExists: boolean): boolean {
	if (deps.skills().length === 0) return false;
	const configured = Object.keys(deps.triggers());
	if (configured.length === 0) return !configExists;
	const orphans = findOrphanTriggerKeys({ skills: deps.skills(), triggers: deps.triggers() });
	return orphans.length === configured.length;
}
