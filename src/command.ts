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

import { auditSkills, findOrphanTriggerKeys } from "./lib/trigger-audit.ts";
import { skillDirName, type SkillRef, type TriggerMap } from "./lib/suggest.ts";

export interface CommandDeps {
	/** 已加载的技能（`before_agent_start` 之后才有值）。 */
	skills: () => readonly SkillRef[];
	triggers: () => TriggerMap;
	noName: () => ReadonlySet<string>;
	/** 生效的配置文件路径（`configFile()`）。 */
	configPath: () => string;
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

/**
 * 给模型的配置提示词：它自己会读文件、问用户、写盘。
 *
 * 只教两件事——**判断这是初始化还是调整**，以及**问用户想做什么**。具体写法在 README 里，
 * 模型写到那一步会去读；提示词里再抄一份只会过期。
 */
export function buildConfigPrompt(deps: CommandDeps): string {
	const installed = [...new Set(deps.skills().map(skillName).filter(Boolean))].sort();
	const missing = unconfiguredSkills(deps);

	const lines = ["帮我整理 skill-latch 的触发词表。先看现场，再问我。", ""];
	lines.push(`配置文件：${deps.configPath()}（写法说明：${deps.readmePath}）`);
	if (installed.length === 0) {
		lines.push("现在一个技能都没加载到——先告诉我这条，别往下编。");
		return lines.join("\n");
	}
	lines.push(`已装技能 ${installed.length} 个：${installed.slice(0, MAX_LISTED).join("、")}${installed.length > MAX_LISTED ? " 等" : ""}`);
	lines.push(
		missing.length === 0
			? "状态：每个技能都已经有触发词了。"
			: `状态：还有 ${missing.length} 个没配触发词——${missing.slice(0, MAX_LISTED).join("、")}${missing.length > MAX_LISTED ? " 等" : ""}`,
	);
	lines.push(
		"",
		"怎么判断这是哪种活：",
		"- 没有用户配置、或大部分技能没词 → 这是初始化：读完写法说明，问我“这些事我们平时怎么称呼”，按我的说法建表。",
		"- 已经有词、只少数缺或想改 → 这是调整：先读现有配置，问我这次想改哪块，别整份重写。",
		"- 拿不准就问我，别猜。",
		"然后问我想做什么，别自己定方向。改完告诉我 `/reload` 才生效。",
	);
	return lines.join("\n");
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
