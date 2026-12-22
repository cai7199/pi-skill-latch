import { isAbsolute, join, resolve } from "node:path";

/** `packages` 的一条条目指向哪个源：字符串本身，或对象形态的 `source`。
 *
 *  pi 允许 `{ source, skills }` 这种对象条目（带技能过滤）。只认字符串的读法会把对象条目
 *  当成“没装”，这正是 BCP 误报的另一条路径；统一从这里取源。 */
export function packageSourceOf(item: unknown): string | undefined {
	const source = typeof item === "string" ? item : (item as { source?: unknown } | null)?.source;
	return typeof source === "string" && source.trim() !== "" ? source.trim() : undefined;
}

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

/** `npm:billion-context@1.2.3` → `billion-context`（scope 开头的 `@` 不属于版本）。 */
function npmNameOf(spec: string): string {
	const bare = spec.replace(/^npm:/, "");
	const at = bare.indexOf("@", 1);
	return at === -1 ? bare : bare.slice(0, at);
}

/**
 * 一条 `packages` 条目最终装在哪。pi 的两种前缀各有自己的目录，直接 `join` 会拼出带冒号的
 * 假路径——于是“装了”被报成“装坏了”（VM 上 `npm:billion-context` 就这么被误报过）。
 *
 *   npm:<name>[@ver]        → <agentDir>/npm/node_modules/<name>
 *   git:<host>/<path>[#ref] → <agentDir>/git/<host>/<path>
 *   其余（相对/绝对路径）    → 相对 agentDir 解析
 */
export function resolvePackageDir(agentDir: string, entry: string): string {
	if (entry.startsWith("npm:")) return join(agentDir, "npm", "node_modules", npmNameOf(entry));
	if (entry.startsWith("git:")) return join(agentDir, "git", ...entry.slice(4).split("#")[0].split("/").filter(Boolean));
	return isAbsolute(entry) ? entry : resolve(agentDir, entry);
}
