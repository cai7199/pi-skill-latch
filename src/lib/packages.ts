/**
 * `packages` 清单里的一条，指的是不是某个包。
 *
 * 为什么不用 `entry.includes(name)`：`my-billion-context-fork`、`billion-context-docs` 都会命中，
 * 而"装了个同名前缀的包"不等于那个包在。这里按路径段比对——整段相等才算，版本号先剥掉。
 * `npm:billion-context`、`npm:billion-context@0.1.218`、`./deps/billion-context`、
 * `git:github.com/a/billion-context`、`C:\agent\npm\node_modules\billion-context` 都认。
 */
export function mentionsPackage(entry: string, name: string): boolean {
	return entry
		.replace(/^npm:/, "")
		.split(/[\\/]/)
		.some((segment) => segment.replace(/@[^@]*$/, "") === name);
}
