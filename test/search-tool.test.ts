// lib/search-tool.ts：L0 条件、L1 能力，以及 codemode 消费的结构化输出。
import assert from "node:assert/strict";
import { test } from "node:test";

import { Value } from "typebox/value";

import {
	SEARCH_TOOL_DESCRIPTION,
	SEARCH_TOOL_GUIDELINE,
	searchToolSpec,
} from "../src/lib/search-tool.ts";
import type { SkillRef } from "../src/lib/suggest.ts";

const skills: SkillRef[] = [
	{
		name: "spectre",
		description: "Run Spectre simulations from a netlist.",
		filePath: "C:/skills/spectre/SKILL.md",
	},
	{
		name: "office-docx",
		description: "Create and edit Word documents.",
		filePath: "C:/skills/office-docx/SKILL.md",
	},
];

test("L0 点名工具，L1 只讲能力，工具定义不再重复挂 promptGuidelines", () => {
	const spec = searchToolSpec(() => [], () => ({}));

	assert.match(SEARCH_TOOL_GUIDELINE, /`search_skills`/);
	assert.doesNotMatch(SEARCH_TOOL_GUIDELINE, /this tool|the tool/i);
	assert.match(SEARCH_TOOL_GUIDELINE, /specialized task|improvised workflow/);
	assert.match(SEARCH_TOOL_GUIDELINE, /only a shortcut/);

	assert.match(SEARCH_TOOL_DESCRIPTION, /no query lists all/);
	assert.doesNotMatch(SEARCH_TOOL_DESCRIPTION, /specialized task/);
	assert.equal("promptGuidelines" in spec, false);
	assert.equal(typeof spec.outputSchema, "object");
});

test("结构化输出：全表、命中、0 命中都带固定形状", async () => {
	const spec = searchToolSpec(() => skills, () => ({ spectre: ["simulation"] }));

	const full = await spec.execute("t-full", undefined);
	assert.deepEqual(full.structuredContent, {
		count: 2,
		hits: [
			{
				name: "spectre",
				description: "Run Spectre simulations from a netlist.",
				location: "C:/skills/spectre/SKILL.md",
				matched: [],
			},
			{
				name: "office-docx",
				description: "Create and edit Word documents.",
				location: "C:/skills/office-docx/SKILL.md",
				matched: [],
			},
		],
	});
	assert.equal(Value.Check(spec.outputSchema, full.structuredContent), true);

	const hit = await spec.execute("t-hit", { query: "simulation" });
	assert.deepEqual(hit.structuredContent, {
		count: 1,
		hits: [
			{
				name: "spectre",
				description: "Run Spectre simulations from a netlist.",
				location: "C:/skills/spectre/SKILL.md",
				matched: ["simulation"],
			},
		],
	});
	assert.equal(Value.Check(spec.outputSchema, hit.structuredContent), true);

	const none = await spec.execute("t-none", { query: "no-such-skill" });
	assert.deepEqual(none.structuredContent, { count: 0, hits: [] });
	assert.equal(Value.Check(spec.outputSchema, none.structuredContent), true);
});

test("结构化输出不吃文本字段：没有 description 就不编一个", async () => {
	const bare: SkillRef[] = [{ name: "bare", filePath: "C:/skills/bare/SKILL.md" }];
	const spec = searchToolSpec(() => bare, () => ({}));

	const result = await spec.execute("t-bare", undefined);
	assert.deepEqual(result.structuredContent, {
		count: 1,
		hits: [{ name: "bare", location: "C:/skills/bare/SKILL.md", matched: [] }],
	});
	assert.equal(Value.Check(spec.outputSchema, result.structuredContent), true);
});
