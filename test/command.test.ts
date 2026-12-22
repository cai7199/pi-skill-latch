// command.ts 的纯逻辑：`/skill-latch` 发给模型的提示词，以及启动体检的判据。
//
// 这里钉的不是文案，而是三件会影响模型行为的事实：
// - 提示词必须带**生效的**配置文件路径（否则模型去改示例文件，装了等于没装）；
// - 没配词的技能必须点名（否则模型不知道该配谁，只能猜）；
// - 一个技能都没加载时不能编造清单（说"没加载到"比给一份幻觉表安全）。
import assert from "node:assert/strict";
import { sep } from "node:path";
import { test } from "node:test";

import { buildConfigPrompt, configUnusable, displayPath, unconfiguredSkills, warningLine, type CommandDeps } from "../src/command.ts";
import type { SkillRef } from "../src/lib/suggest.ts";

function skill(name: string, dir = name): SkillRef {
	return { name, description: name, filePath: `/repo/skills/${dir}/SKILL.md` };
}

function deps(overrides: Partial<CommandDeps> = {}): CommandDeps {
	return {
		skills: () => [skill("writing"), skill("office-docx")],
		triggers: () => ({ writing: ["论文"], "office-docx": ["docx"] }),
		noName: () => new Set<string>(),
		configPath: () => "/user/skill-latch.json",
		hasUserConfig: () => false,
		readmePath: "/pkg/README.md",
		...overrides,
	};
}

test("没配置 → 初始化任务：规则文档、技能清单与写入路径", () => {
	const text = buildConfigPrompt(deps());
	assert.match(text, /初始化任务/);
	assert.ok(text.includes("读配置规则：" + displayPath("/pkg/README.md")));
	assert.match(text, /已装技能 2 个：office-docx\(1\) · writing\(1\)/);
	assert.ok(text.includes("3. 我确认后写进：" + displayPath("/user/skill-latch.json")));
	assert.match(text, /\/reload/);
});

test("displayPath：统一成当前平台的分隔符", () => {
	const expected = sep === "\\" ? "E:\\repo\\skills" : "E:/repo/skills";
	assert.equal(displayPath("E:/repo/skills"), expected);
	assert.equal(displayPath(expected), expected);
});

test("两种任务都先查 bcp 注册顺序，且必须排在其前面", () => {
	for (const hasUserConfig of [false, true]) {
		const text = buildConfigPrompt(deps({ hasUserConfig: () => hasUserConfig }));
		assert.match(text, /billion-context/);
		assert.match(text, /packages 数组里本包必须在它前面（更靠前 = 先加载），否则 skill-latch 失效/);
	}
});

test("有配置 → 修复/调整任务：现场、状态与「本次修复完成」", () => {
	const text = buildConfigPrompt(deps({ hasUserConfig: () => true }));
	assert.match(text, /修复\/调整任务/);
	assert.ok(text.includes("配置文件：" + displayPath("/user/skill-latch.json")));
	assert.ok(text.includes("规则文档：" + displayPath("/pkg/README.md")));
	assert.match(text, /状态：全部已配。/);
	assert.match(text, /本次修复完成/);
	assert.match(text, /问我这次想调整哪块/);
});

test("没配词的技能被点名", () => {
	const text = buildConfigPrompt(
		deps({
			hasUserConfig: () => true,
			skills: () => [skill("writing"), skill("verilog-lint")],
			triggers: () => ({ writing: ["论文"] }),
		}),
	);
	assert.match(text, /还有 1 个没配——verilog-lint/);
});

test("静音的技能标出来，不算缺口", () => {
	const text = buildConfigPrompt(
		deps({ hasUserConfig: () => true, skills: () => [skill("writing"), skill("paper")], triggers: () => ({ writing: ["论文"], paper: [] }) }),
	);
	assert.match(text, /paper\(静音\) · writing\(1\)/);
	assert.match(text, /状态：全部已配。/);
});

test("一个技能都没加载时不编造清单", () => {
	const text = buildConfigPrompt(deps({ skills: () => [] }));
	assert.match(text, /一个技能都没加载到/);
	assert.doesNotMatch(text, /已装技能 0 个/);
});

test("unconfiguredSkills：只靠名字兜底的也算没配", () => {
	const names = unconfiguredSkills(
		deps({
			skills: () => [skill("writing"), skill("ab"), skill("verilog-lint")],
			triggers: () => ({ writing: ["论文"] }),
		}),
	);
	// writing 有词；verilog-lint 只有名字兜底（warn）；ab 连名字都不够长（error）。
	assert.deepEqual(names.sort(), ["ab", "verilog-lint"]);
});

test("unconfiguredSkills：[] 是静音，不该被催", () => {
	const names = unconfiguredSkills(deps({ skills: () => [skill("writing")], triggers: () => ({ writing: [] }) }));
	assert.deepEqual(names, []);
});

test("configUnusable：没有配置文件又一条词都没有 → 报", () => {
	assert.equal(configUnusable(deps({ triggers: () => ({}) }), false), true);
});

test("configUnusable：配置文件在、只是空表 → 用户自行管理，不拦", () => {
	assert.equal(configUnusable(deps({ triggers: () => ({}) }), true), false);
});

test("configUnusable：键全对不上已装技能 → 报", () => {
	assert.equal(
		configUnusable(
			deps({ skills: () => [skill("writing")], triggers: () => ({ gamma: ["x"], delta: ["y"] }) }),
			true,
		),
		true,
	);
});

test("configUnusable：有一部分对得上就不算坏", () => {
	assert.equal(
		configUnusable(
			deps({ skills: () => [skill("writing")], triggers: () => ({ writing: ["论文"], gamma: ["x"] }) }),
			true,
		),
		false,
	);
});

test("configUnusable：还没加载技能时不报", () => {
	assert.equal(configUnusable(deps({ skills: () => [] }), false), false);
});

test("warningLine：先点名没配触发词的技能，再分项说错位/BCP 坏路径，健康时不出声", () => {
	assert.equal(warningLine([], {}), undefined);
	assert.equal(
		warningLine(["prompt-schema-contract"], {}),
		"skill-latch: 1 个技能还没有触发词（prompt-schema-contract），请执行/skill-latch",
	);
	assert.equal(
		warningLine(["a", "b"], { configMismatch: true }),
		"skill-latch: 2 个技能还没有触发词（a、b）；触发词表与已装技能对不上，请执行/skill-latch",
	);
	assert.equal(
		warningLine([], { configMismatch: true }),
		"skill-latch: 触发词表与已装技能对不上，请执行/skill-latch",
	);
	// BCP 条目指向的目录不在是独立原因；没装 BCP 不构成告警（调用方不传 bcpBroken）。
	assert.equal(
		warningLine([], { bcpBroken: true }),
		"skill-latch: settings.json 里的 billion-context 条目指向的目录不存在；请修正或移除该条目",
	);
	const many = Array.from({ length: 30 }, (_, index) => `s${index}`);
	assert.match(warningLine(many, {}) ?? "", /^skill-latch: 30 个技能还没有触发词（s0、.* 等）/);
});
