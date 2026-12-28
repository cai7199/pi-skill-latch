/**
 * 在消息文本里找 ACP 的 ref 标签（纯逻辑，便于单测）。
 *
 * ACP 不把 ref 挂在消息对象上，它把 `<acp tokens="..." type="...">m00100</acp>` 拼进消息
 * 文本的开头（pipeline 末节点 `createRenderRefsNode` 渲染时分配）。所以想拿编号只能正则。
 *
 * 标签只出现在**文本**上：工具调用的 `input` 是结构化对象，没有前缀；一张文档里的 `<acp>`
 * 也不带合法编号。所以「能 grab 到编号」本身就证明这条消息是**正文消息**而不是模型引用
 * 文档的那一条——定位技能正文不用再想别的办法。
 */

/**
 * ACP 的 ref 标签挂在消息文本**末尾**：`<正文><acp tokens="…" type="…">m00100</acp>`。
 * 早先按行首前缀去匹配，实测一条都对不上（诊断日志里 read 结果全部取不到号）。
 *
 * 只认末尾：正文里引用格式的字符串（比如文档里写的例子）带不上 `\s*$`。
 */
export const ACP_REF_PATTERN = /<acp\s[^>]*>(m[0-9]{1,8})<\/acp>\s*$/;

/**
 * context-manager 的标签复用 `<acp>`，但形状不同：它把标签**前插**到 user/toolResult
 * 正文开头（字符串是 `<tag>\n正文`，数组是首段 text 为 tag），标签体是 `m<entryId>`
 * （会话条目 id，如 `mc861cf49`，不一定数字）。它不是 ACP 的顺序编号，不能做 `ref - 1`；
 * 边界改为按消息位置找前一个安全 token（或摘要块 id）。
 */
export const CONTEXT_MANAGER_REF_PATTERN = /^\s*<acp(?:\s[^>]*)?>(m[A-Za-z0-9._:-]{1,64})<\/acp>/;

/** context-manager 渲染摘要块的头部：`[context summary b3 | ...]`。 */
export const CONTEXT_MANAGER_SUMMARY_PATTERN = /^\s*\[context summary (b\d+) \|/;

/** 编号 → `m00100`。跟 ACP 的补零位数一致，写进提示文案时不留猜的空间。 */
export function formatRef(ref: number): string {
	return `m${String(ref).padStart(5, "0")}`;
}

/** 把 `m00100` 读成 100；不是合法 ref 返回 null。写回提示文案前用它校验一遍。 */
export function parseRefNumber(value: unknown): number | null {
	if (typeof value !== "string") return null;
	const match = /^m(\d{1,5})$/i.exec(value.trim());
	if (!match) return null;
	const n = Number(match[1]);
	return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * 按消息对象缓存纯文本提取：每请求的 context/context_with_system 钩子会反复扫同一批消息，
 * 消息对象跨请求身份稳定（宿主若深克隆消息只会产生缓存 miss，结果不变）。
 */
const messageTextCache = new WeakMap<object, string>();

/** 消息的纯文本部分：字符串 content 直接用，数组 content 只收 text 块。 */
export function messageTextOf(message: unknown): string {
	if (typeof message !== "object" || message === null) return "";
	const cached = messageTextCache.get(message);
	if (cached !== undefined) return cached;
	const { content } = message as { content?: unknown };
	let text = "";
	if (typeof content === "string") text = content;
	else if (Array.isArray(content)) {
		const parts: string[] = [];
		for (const part of content) {
			if (typeof part !== "object" || part === null) continue;
			const { type, text: chunk } = part as { type?: unknown; text?: unknown };
			if (type === "text" && typeof chunk === "string") parts.push(chunk);
		}
		text = parts.join("");
	}
	messageTextCache.set(message, text);
	return text;
}

/**
 * 消息末尾标签里的 ref 编号；没有标签返回 `null`。
 *
 * 只认末尾：正文里引用的 `m00100` 是裸编号，末尾也不该出现一个完整的标签。
 */
export function acpRefOf(message: unknown): number | null {
	const text = messageTextOf(message);
	if (!text) return null;
	const match = ACP_REF_PATTERN.exec(text);
	if (!match) return null;
	const n = Number(match[1].slice(1));
	return Number.isInteger(n) && n > 0 ? n : null;
}

/** context-manager 前插标签里的 ref（保留原字符串，如 `mc861cf49`）；不是则 null。 */
export function contextManagerRefOf(message: unknown): string | null {
	const text = messageTextOf(message);
	if (!text) return null;
	const match = CONTEXT_MANAGER_REF_PATTERN.exec(text);
	if (!match) return null;
	const ref = match[1]!;
	return /^mblocked$/i.test(ref) ? null : ref;
}

/** 按消息对象缓存 ref 结果（两个正则只跑一次）。 */
const messageRefCache = new WeakMap<object, number | string | null>();

/** 消息上能认出的 ref：优先 context-manager 前插标签，再退 ACP 末尾数字标签。 */
export function messageRefOf(message: unknown): number | string | null {
	if (typeof message !== "object" || message === null) return null;
	const cached = messageRefCache.get(message);
	if (cached !== undefined) return cached;
	const ref = contextManagerRefOf(message) ?? acpRefOf(message);
	messageRefCache.set(message, ref);
	return ref;
}

/** context-manager 渲染出的摘要块 id（如 `b3`）；非 user 消息不算。 */
export function contextManagerSummaryBlockIdOf(message: unknown): string | null {
	if (typeof message !== "object" || message === null) return null;
	const role = (message as { role?: unknown }).role;
	if (role !== "user") return null;
	const text = messageTextOf(message);
	if (!text) return null;
	return CONTEXT_MANAGER_SUMMARY_PATTERN.exec(text)?.[1] ?? null;
}

/** 边界 token 的展示文本：ACP 数字补零，context-manager 原样（`mabc` 或摘要块 `b3`）。 */
export function formatBoundaryRef(ref: number | string): string {
	return typeof ref === "number" ? formatRef(ref) : ref;
}

export interface ReadBoundaryHit {
	ref: number | string;
	index: number;
}

function isAssistantToolCall(message: unknown, toolCallId: string): boolean {
	if (typeof message !== "object" || message === null || toolCallId === "") return false;
	const { role, content } = message as { role?: unknown; content?: unknown };
	if (role !== "assistant" || !Array.isArray(content)) return false;
	return content.some((part) => {
		if (typeof part !== "object" || part === null) return false;
		const p = part as { type?: unknown; id?: unknown };
		return p.type === "toolCall" && p.id === toolCallId;
	});
}

/**
 * 给一条已定位的 read 结果算安全边界。
 *
 * - legacy ACP：结果消息末尾的 ref 是顺序编号，安全边界是前一号（旧逻辑不变）；
 *   结果无号则向前找最近的有号消息。
 * - context-manager：结果自身带前插 ref `m<entryId>`，压到该 ref 会把结果一起折掉。
 *   要取**发起 read 的 assistant toolCall 组之前**最近的安全 token：优先前插 ref；
 *   前面没有消息 ref 时退到渲染摘要块 id（`b3`，context-manager 接受块端点）。
 *   找不到返回 null：正文已定位但给不出边界，之后消失仍可提示被折走。
 */
export function readResultBoundary(
	messages: readonly unknown[],
	resultIndex: number,
	refs: readonly (number | string | null)[],
): ReadBoundaryHit | null {
	if (resultIndex < 0 || resultIndex >= messages.length) return null;
	const own = refs[resultIndex] ?? null;
	if (typeof own === "number") return { ref: own - 1, index: resultIndex };
	if (typeof own === "string") {
		const result = messages[resultIndex] as { toolCallId?: unknown } | undefined;
		const callId = typeof result?.toolCallId === "string" ? result.toolCallId : "";
		let groupStart = resultIndex;
		if (callId !== "") {
			for (let i = resultIndex - 1; i >= 0; i -= 1) {
				if (isAssistantToolCall(messages[i], callId)) {
					groupStart = i;
					break;
				}
			}
		}
		for (let i = groupStart - 1; i >= 0; i -= 1) {
			const ref = refs[i];
			if (typeof ref === "string" || typeof ref === "number") return { ref, index: i };
			const blockId = contextManagerSummaryBlockIdOf(messages[i]);
			if (blockId) return { ref: blockId, index: i };
		}
		return null;
	}
	for (let i = resultIndex - 1; i >= 0; i -= 1) {
		const ref = refs[i];
		if (ref !== null && ref !== undefined) return { ref, index: i };
	}
	return null;
}
