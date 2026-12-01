// command.ts 的纯逻辑：`/skill-latch` 发给模型的提示词，以及启动体检的判据。
//
// 这里钉的不是文案，而是三件会影响模型行为的事实：
// - 提示词必须带**生效的**配置文件路径（否则模型去改示例文件，装了等于没装）；
// - 没配词的技能必须点名（否则模型不知道该配谁，只能猜）；
// - 一个技能都没加载时不能编造清单（说"没加载到"比给一份幻觉表安全）。
import assert from "node:assert/strict";
import { test } from "node:test";

import { buildConfigPrompt, configUnusable, unconfiguredSkills, type CommandDeps } from "../src/command.ts";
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
		readmePath: "/pkg/README.md",
		...overrides,
	};
}

test("提示词带生效路径、写法说明与已装技能清单", () => {
	const text = buildConfigPrompt(deps());
	assert.match(text, /配置文件：\/user\/skill-latch\.json（写法说明：\/pkg\/README\.md）/);
	assert.match(text, /已装技能 2 个：office-docx、writing/);
	assert.match(text, /\/reload/);
});

test("提示词教模型分「初始化」与「调整」两种活，并要求先问用户", () => {
	const text = buildConfigPrompt(deps());
	assert.match(text, /初始化/);
	assert.match(text, /调整/);
	assert.match(text, /问我想做什么，别自己定方向/);
});

test("没配词的技能被点名", () => {
	const text = buildConfigPrompt(
		deps({
			skills: () => [skill("writing"), skill("verilog-lint")],
			triggers: () => ({ writing: ["论文"] }),
		}),
	);
	assert.match(text, /还有 1 个没配触发词——verilog-lint/);
});

test("全部配好时明确说已就绪，不再列缺口", () => {
	const text = buildConfigPrompt(deps());
	assert.doesNotMatch(text, /没配触发词/);
	assert.match(text, /每个技能都已经有触发词了/);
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
