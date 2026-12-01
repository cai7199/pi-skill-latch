/**
 * package-roots.ts — 从 `settings.json` 的 `packages` 里挑出「用户自己的本地包」。
 *
 * 为什么只认按路径装载的条目：`npm:` 与 `git:` 装进来的包归 pi 管，`pi update --extensions`
 * 会把它们硬切回 `HEAD`——把配置写在那儿，升级一次就没了。按路径挂载的包（`../../my-pack`
 * 这种）是用户自己的目录，pi 从不改写它，配置放那儿才活得下去。
 *
 * 纯函数：不读盘、不 import pi，数组进、数组出，便于单测。
 */
import { isAbsolute, resolve } from "node:path";

/** 条目可能是字符串，也可能是 `{ source: "..." }`（pi 允许对象形态带 `skills` 过滤）。 */
function sourceOf(item: unknown): string | undefined {
	if (typeof item === "string") return item;
	const source = (item as { source?: unknown } | null)?.source;
	return typeof source === "string" ? source : undefined;
}

/**
 * 本地包根目录，按 `packages` 里的顺序。
 *
 * 相对路径按 agent 目录解析（pi 就是这么解析的）；重复条目只留第一次；空串与非包装载形态忽略。
 */
export function localPackageRoots(packages: readonly unknown[], agentDirPath: string): string[] {
	const roots: string[] = [];
	for (const item of packages) {
		const entry = sourceOf(item)?.trim();
		if (!entry) continue;
		if (entry.startsWith("npm:") || entry.startsWith("git:")) continue;
		const absolute = isAbsolute(entry) ? entry : resolve(agentDirPath, entry);
		if (!roots.includes(absolute)) roots.push(absolute);
	}
	return roots;
}
