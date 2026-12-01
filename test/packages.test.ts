import assert from "node:assert/strict";
import { test } from "node:test";

import { mentionsPackage } from "../src/lib/packages.ts";

// `packages` 里的条目形态各异；判据必须只认"整段相等"，否则同类包会被当成那个包。
test("mentionsPackage：认 npm: / 相对路径 / git: / 绝对路径", () => {
	assert.equal(mentionsPackage("npm:billion-context", "billion-context"), true);
	assert.equal(mentionsPackage("npm:billion-context@0.1.218", "billion-context"), true);
	assert.equal(mentionsPackage("./deps/billion-context", "billion-context"), true);
	assert.equal(mentionsPackage("git:github.com/x/billion-context", "billion-context"), true);
	assert.equal(mentionsPackage("C:\\agent\\npm\\node_modules\\billion-context", "billion-context"), true);
});

test("mentionsPackage：同名前缀的别的包不算", () => {
	assert.equal(mentionsPackage("npm:my-billion-context-fork", "billion-context"), false);
	assert.equal(mentionsPackage("npm:billion-context-docs", "billion-context"), false);
	assert.equal(mentionsPackage("npm:pi-skill-latch", "billion-context"), false);
});
