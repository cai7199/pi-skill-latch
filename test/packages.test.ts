import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { test } from "node:test";

import { ACP_PACKAGE_NAMES, mentionsPackage, packageSourceOf, resolvePackageDir } from "../src/lib/packages.ts";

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

test("packageSourceOf：字符串条目与 {source} 对象条目都取到源，坏形态忽略", () => {
	assert.equal(packageSourceOf("npm:billion-context"), "npm:billion-context");
	assert.equal(packageSourceOf({ source: "../../deps/billion-context", skills: ["!a"] }), "../../deps/billion-context");
	assert.equal(packageSourceOf({ source: "  ./padded  " }), "./padded");
	assert.equal(packageSourceOf({ skills: ["a"] }), undefined);
	assert.equal(packageSourceOf({ source: 42 }), undefined);
	assert.equal(packageSourceOf(undefined), undefined);
});

// 安装位置不能直接 `join`：`npm:` / `git:` 是 pi 自己的目录约定，拼成带冒号的路径就会
// 把“装了”报成“装坏了”。VM 上 `npm:billion-context` 就是这么误报的。
test("resolvePackageDir：按 pi 的落盘约定解 npm: 与 git: 条目", () => {
	const agent = "C:\\agent";
	assert.equal(resolvePackageDir(agent, "npm:billion-context"), join(agent, "npm", "node_modules", "billion-context"));
	assert.equal(resolvePackageDir(agent, "npm:billion-context@0.1.218"), join(agent, "npm", "node_modules", "billion-context"));
	assert.equal(resolvePackageDir(agent, "npm:@scope/thing@1.2.0"), join(agent, "npm", "node_modules", "@scope", "thing"));
	assert.equal(
		resolvePackageDir(agent, "git:github.com/cai7199/pi-private#v1"),
		join(agent, "git", "github.com", "cai7199", "pi-private"),
	);
	assert.equal(resolvePackageDir(agent, "./deps/x"), resolve(agent, "./deps/x"));
	assert.equal(resolvePackageDir(agent, "D:\\abs\\x"), "D:\\abs\\x");
});
