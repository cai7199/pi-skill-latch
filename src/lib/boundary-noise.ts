/**
 * 吞掉 pi 的 `<boundary>` 噪音。
 *
 * pi 在「回合结束，但这一回合没有落盘的助手消息」时会打一行：
 *   `Extension error (<boundary>): turn_end could not resolve the persisted assistant entry ID`
 * 条件只有一个：**有扩展注册了 `turn_end`**。一次性模式下的斜杠命令必然踩中（命令插一条用户
 * 消息就收工，没有助手回复），而 `billion-context`、`pi-lens` 都挂着 `turn_end`——所以这行
 * 跟本包注册不注册无关，靠"少注册"绕不过去。
 *
 * 语义上它也不该是 error：没有助手消息的回合，本来就没有可锚定的条目。这里只吞这一行，
 * 别的 `console.error` 原样放行（`console.error` 是全局的，所以匹配收窄到精确文案）。
 */
export function isBoundaryNoise(line: string): boolean {
	return line.includes("<boundary>)") && line.includes("turn_end could not resolve");
}

const MUTED = Symbol.for("skill-latch.boundary-noise-muted");

/** 幂等：多个副本（本地 + 发布版）同时加载时只包一层。 */
export function muteBoundaryNoise(): void {
	const current = console.error as typeof console.error & { [MUTED]?: true };
	if (current[MUTED]) return;
	const original = console.error.bind(console);
	const wrapped = ((...args: unknown[]): void => {
		const first = typeof args[0] === "string" ? args[0] : "";
		if (isBoundaryNoise(first)) return;
		original(...args);
	}) as typeof console.error & { [MUTED]?: true };
	wrapped[MUTED] = true;
	console.error = wrapped;
}
