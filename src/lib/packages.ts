/**
 * `packages` 清单里的一条，指的是不是某个包（或它的某个历史名）。
 *
 * 为什么不用 `entry.includes(name)`：`my-billion-context-fork`、`billion-context-docs` 都会命中，
 * 而"装了个同名前缀的包"不等于那个包在。这里按路径段比对——整段相等才算，版本号先剥掉。
 * `npm:billion-context`、`npm:billion-context@0.1.218`、`./deps/billion-context`、
 * `git:github.com/a/billion-context`、`C:\agent\npm\node_modules\billion-context` 都认。
 */
export function mentionsPackage(entry: string, name: string | readonly string[]): boolean {
	const names = typeof name === "string" ? [name] : name;
	return entry
		.replace(/^npm:/, "")
		.split(/[\\/]/)
		.some((segment) => names.includes(segment.replace(/@[^@]*$/, "")));
}

/**
 * billion-context（ACP）的包名家族。
 *
 * 它在 0.1.216 改名：之前叫 `billion-context-pi`，旧版仍在用，功能一样（边界行靠 ACP 的
 * `mNNNNN` 编号，两版都有）。所以两个名字都算"它在"——只认新名会把老用户报成没装。
 * 再加变体就在这一行里加，别退回子串匹配。
 */
export const ACP_PACKAGE_NAMES: readonly string[] = ["billion-context", "billion-context-pi"];
