import assert from "node:assert/strict";
import { test } from "node:test";

import { ACP_PACKAGE_NAMES, mentionsPackage } from "../src/lib/packages.ts";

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

// ACP 用过两个包名：0.1.216 起 `billion-context`，之前叫 `billion-context-pi`。只认新名会把
// 老用户报成"没装"，然后每次启动都弹那条警告。
test("ACP 家族：新旧两个名字都认，别的变体不认", () => {
	assert.equal(mentionsPackage("npm:billion-context", ACP_PACKAGE_NAMES), true);
	assert.equal(mentionsPackage("npm:billion-context-pi", ACP_PACKAGE_NAMES), true);
	assert.equal(mentionsPackage("npm:billion-context-pi@0.1.83", ACP_PACKAGE_NAMES), true);
	assert.equal(
		mentionsPackage("../../third-party/b717e0/0.1.216/payload/node_modules/billion-context", ACP_PACKAGE_NAMES),
		true,
	);
	assert.equal(mentionsPackage("../../third-party/abc/0.1.83/payload/node_modules/billion-context-pi", ACP_PACKAGE_NAMES), true);
	assert.equal(mentionsPackage("npm:my-billion-context-fork", ACP_PACKAGE_NAMES), false);
	assert.equal(mentionsPackage("npm:billion-context-docs", ACP_PACKAGE_NAMES), false);
});
