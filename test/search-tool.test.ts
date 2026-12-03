// lib/search-tool.ts：L0 条件与 L1 能力的拆分。
import assert from "node:assert/strict";
import { test } from "node:test";

import {
	SEARCH_TOOL_DESCRIPTION,
	SEARCH_TOOL_GUIDELINE,
	searchToolSpec,
} from "../src/lib/search-tool.ts";

test("L0 点名工具，L1 只讲能力", () => {
	const spec = searchToolSpec(() => [], () => ({}));

	assert.match(SEARCH_TOOL_GUIDELINE, /`search_skills`/);
	assert.doesNotMatch(SEARCH_TOOL_GUIDELINE, /this tool|the tool/i);
	assert.match(SEARCH_TOOL_GUIDELINE, /specialized task|improvised workflow/);
	assert.match(SEARCH_TOOL_GUIDELINE, /only a shortcut/);

	assert.match(SEARCH_TOOL_DESCRIPTION, /no query lists all/);
	assert.doesNotMatch(SEARCH_TOOL_DESCRIPTION, /specialized task/);
	assert.deepEqual(spec.promptGuidelines, [SEARCH_TOOL_GUIDELINE]);
});
