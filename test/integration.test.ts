// 入口的接线冒烟：用桩 ExtensionAPI 驱动真实的钩子序列。
//
// 纯逻辑各有单测，但「配置怎么读、钩子按什么顺序、没有 ACP 时哪几块不跑」只有把入口跑起来
// 才看得见。pi 的扩展入口就是一个函数，桩掉 `on` / `registerTool` 就能在测试里复现：
//   before_agent_start → input → context_with_system → tool_call → context_with_system …
// 钩子之间按 pi 的约定接力（`context_with_system` 的返回值是下一位的入参），见 run()。
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import skillLatch from "../src/index.ts";
import { claimEntry, resetEntryClaim } from "../src/entry-gate.ts";

const BODY = "# demo-skill\n\nRun the simulation.\n";

type Handler = (event: any) => unknown;

class StubPi {
	handlers = new Map<string, Handler[]>();
	tools: any[] = [];
	commands = new Map<string, any>();
	sent: string[] = [];

	registerCommand(name: string, spec: any): void {
		this.commands.set(name, spec);
	}

	sendUserMessage(message: string): void {
		this.sent.push(message);
	}

	on(event: string, handler: Handler): () => void {
		const list = this.handlers.get(event) ?? [];
		list.push(handler);
		this.handlers.set(event, list);
		return () => {
			const now = this.handlers.get(event) ?? [];
			const at = now.indexOf(handler);
			if (at >= 0) now.splice(at, 1);
		};
	}

	registerTool(spec: any): () => void {
		this.tools.push(spec);
		return () => {};
	}

	/** 按 pi 的接力语义跑一条钩子链：返回 `{messages}` 的处理器把消息列表交给下一位。 */
	async run(event: string, payload: any): Promise<any> {
		let current = payload;
		for (const handler of this.handlers.get(event) ?? []) {
			const result = await handler(current);
			if (result !== undefined && typeof result === "object" && result !== null && "messages" in result) {
				current = { ...current, messages: (result as { messages: unknown[] }).messages };
			}
		}
		return current;
	}
}

interface Fixture {
	pi: StubPi;
	skillPath: string;
	ownConfig: (raw: unknown) => Promise<void>;
}

async function fixture(rawConfig: unknown): Promise<Fixture> {
	const dir = await mkdtemp(join(tmpdir(), "skill-latch-"));
	const skillDir = join(dir, "skills", "demo-skill");
	await mkdir(skillDir, { recursive: true });
	const skillPath = join(skillDir, "SKILL.md");
	await writeFile(skillPath, BODY, "utf8");
	const configPath = join(dir, "skill-latch.json");
	await writeFile(configPath, JSON.stringify(rawConfig), "utf8");
	process.env.SKILL_LATCH_CONFIG = configPath;
	delete process.env.SKILL_LATCH_NATIVE_SKILL_LIST;
	delete process.env.SKILL_LATCH_DEBUG;
	const pi = new StubPi();
	await skillLatch(pi as any);
	return { pi, skillPath, ownConfig: async (raw) => writeFile(configPath, JSON.stringify(raw), "utf8") };
}

const systemOptions = (skillPath: string) => ({
	skills: [{ name: "demo-skill", description: "Simulate circuits.", filePath: skillPath, baseDir: "" }],
	promptGuidelines: [] as string[],
});

// 命令跳在第一次 `before_agent_start` 之前：新用户装完的第一件事就是敲 `/skill-latch`，
// 这时闭包里的技能表还是空的。真实场景里踩过——VM 上发出去的是「一个技能都没加载到」。
test("命令：第一次 before_agent_start 之前就要拿到技能表（向宿主现问）", async () => {
	const { pi, skillPath } = await fixture({ "demo-skill": ["仿真"] });
	const command = pi.commands.get("skill-latch");
	assert.ok(command, "装完不配就是哑的，命令必须注册");

	// 没跑过 before_agent_start，宿主才刚建好哇现问得到，闭包里还是空的
	const ctx = { getSystemPromptOptions: () => systemOptions(skillPath) };
	await command.handler("", ctx);

	const prompt = pi.sent.at(-1) ?? "";
	assert.ok(prompt.includes("demo-skill"), "提示词要带上技能名");
	assert.ok(!prompt.includes("一个技能都没加载到"), "不该对着空表说话");
});

// pi 在「回合结束、但这回合没有落盘的助手消息」时会打 `Extension error (<boundary>)`，
// 条件只有一个：**有人注册了 `turn_end`**。所以它得按需挂——没东西要结算就不该挂着。
test("turn_end 按需挂载：没点名就不挂，点名后才挂", async () => {
	const { pi, skillPath } = await fixture({});
	await pi.run("before_agent_start", { systemPromptOptions: systemOptions(skillPath) });

	assert.equal((pi.handlers.get("turn_end") ?? []).length, 0, "开箱不该挂：斜杠命令的回合会因此报错");

	await pi.run("input", { text: "随便聊聊", source: "interactive" });
	await pi.run("context_with_system", { messages: [{ role: "system", content: "prompt" }] });
	assert.equal((pi.handlers.get("turn_end") ?? []).length, 0, "零命中也不挂");

	await pi.run("input", { text: "demo-skill 是干什么的", source: "interactive" });
	await pi.run("context_with_system", { messages: [{ role: "system", content: "prompt" }] });
	assert.equal((pi.handlers.get("turn_end") ?? []).length, 1, "点名之后才需要结算");
});

const text = (content: unknown): string => {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content.map((part: any) => (part?.type === "text" ? part.text : "")).join("");
};

const hints = (messages: any[]): any[] => messages.filter((m) => text(m.content).includes("<skill-hint>"));

// 回归：其他机器上 packages 里没有 BCP（换成了别的上下文管理扩展）时，每会话都会弹
// 「存在触发词表与skill错位或BCP占位问题」——词表其实配好了，BCP 也不是必需的。
// 没装 BCP 不该告警；只有 packages 里写了它而目录不在才报，且要报明确原因。
test("启动体检：没装 BCP 且词表健康时完全沉默；BCP 条目坏路径单独报", async () => {
	const root = await mkdtemp(join(tmpdir(), "skill-latch-check-"));
	const agent = join(root, "agent");
	await mkdir(agent, { recursive: true });
	const previousAgent = process.env.PI_CODING_AGENT_DIR;
	process.env.PI_CODING_AGENT_DIR = agent;
	try {
		const startupWarnings = async (packages: unknown) => {
			await writeFile(join(agent, "settings.json"), JSON.stringify({ packages }), "utf8");
			const { pi, skillPath } = await fixture({ "demo-skill": ["仿真"] });
			const notices: Array<{ message: string; level?: string }> = [];
			for (const handler of pi.handlers.get("session_start") ?? []) {
				await (handler as (event: unknown, ctx?: unknown) => unknown)(
					{ type: "session_start" },
					{ ui: { notify: (message: string, level?: string) => notices.push({ message, level }) } },
				);
			}
			await pi.run("before_agent_start", { systemPromptOptions: systemOptions(skillPath) });
			return notices;
		};
		assert.deepEqual(await startupWarnings([]), [], "没装 BCP 不是问题：词表健康时不该有警告");
		const broken = await startupWarnings(["../../missing/billion-context"]);
		assert.equal(broken.length, 1, "packages 里写了 BCP 但目录不在 → 报一条");
		assert.match(broken[0].message, /billion-context 条目指向的目录不存在/);
		assert.doesNotMatch(broken[0].message, /错位/);
		assert.equal(broken[0].level, "warning");
		const objectEntry = await startupWarnings([{ source: "../../missing/billion-context", skills: ["!x"] }]);
		assert.equal(objectEntry.length, 1, "对象形态的 packages 条目同样要认出来");
		assert.match(objectEntry[0].message, /billion-context 条目指向的目录不存在/);
	} finally {
		if (previousAgent === undefined) delete process.env.PI_CODING_AGENT_DIR;
		else process.env.PI_CODING_AGENT_DIR = previousAgent;
	}
});

// ── 没有 ACP：纯按需技能通道 ────────────────────────────────────────────────

test("无 ACP：摘掉原生清单、按词表点名，且不钉住任何技能", async () => {
	const { pi, skillPath } = await fixture({ "demo-skill": ["仿真"] });

	const start = await pi.run("before_agent_start", { systemPromptOptions: systemOptions(skillPath) });
	assert.deepEqual(start.systemPromptOptions.skills, [], "原生清单被清空");

	await pi.run("input", { text: "帮我跑个仿真", source: "interactive" });
	const request = await pi.run("context_with_system", { messages: [{ role: "system", content: "prompt" }] });
	const injected = hints(request.messages);
	assert.equal(injected.length, 1, "命中词表 → 注入一条 <skill-hint>");
	assert.match(text(injected[0].content), /demo-skill/);
	assert.ok(text(injected[0].content).includes(skillPath), "提醒里要带路径：模型得知道去 read 哪个文件");

	// 读技能正文：没有 ACP 就不该钉住。钉住的唯一后果是「压过正文就只剩摘要」那类提示，
	// 所以用「旧版 ACP 的紧急提醒末尾有没有被追加说明」来观察。
	await pi.run("tool_call", { toolName: "read", input: { path: skillPath }, toolCallId: "c1" });
	const emergency = { role: "user", content: "⚠️ Context limit reached — compress now.\n\nHOW TO COMPRESS\n…" };
	const after = await pi.run("context_with_system", {
		messages: [{ role: "system", content: "prompt" }, { role: "user", content: "hi" }, emergency],
	});
	const kept = after.messages.find((m: any) => text(m.content).includes("Context limit reached"));
	assert.equal(text(kept.content), text(emergency.content), "没有 ACP：不该往提醒里贴边界提示");
});

test("提醒的寿命只到第一个 turn：失败的 turn 不清，成功的结转一次后彻底安静", async () => {
	const { pi, skillPath } = await fixture({ "demo-skill": ["仿真"] });
	await pi.run("before_agent_start", { systemPromptOptions: systemOptions(skillPath) });
	await pi.run("input", { text: "帮我跑个仿真", source: "interactive" });

	const system = { role: "system", content: "prompt" };
	const first = await pi.run("context_with_system", { messages: [system] });
	assert.equal(hints(first.messages).length, 1, "第一个 turn：全量提醒");

	// 未完成的 turn（限流失败也算）不清白板：那时技能还没被读到，重试必须还能见到名字。
	await pi.run("turn_end", { type: "turn_end", outcome: "error", turnIndex: 0 });
	const retry = await pi.run("context_with_system", { messages: [system] });
	assert.match(text(hints(retry.messages)[0].content), /demo-skill/, "失败的 turn 不清白板");

	// 成功的 turn 结算：点名没读的条目转成最后一次提醒，不再是全量重播。
	await pi.run("turn_end", { type: "turn_end", outcome: "completed", turnIndex: 1 });
	const carried = hints((await pi.run("context_with_system", { messages: [system] })).messages);
	assert.equal(carried.length, 1, "点名没读的条目结转一次");
	assert.match(text(carried[0].content), /Previously named, final reminder: demo-skill/, "第二次是最后提醒");

	// 发出即消费：第三次起彻底安静，否则就成了每条消息计费的墙纸。
	const quiet = await pi.run("context_with_system", { messages: [system] });
	assert.equal(hints(quiet.messages).length, 0, "结转发出即消费：第三次起彻底安静");
});

test("无 ACP：日常压缩提醒不碰（那是 ACP 的东西），search_skills 两条分支都在", async () => {
	const { pi, skillPath } = await fixture({ "demo-skill": ["仿真"] });
	await pi.run("before_agent_start", { systemPromptOptions: systemOptions(skillPath) });

	const gentle = { role: "user", content: "This is an efficiency nudge to compress early.\n\nHOW TO COMPRESS\n…" };
	const request = await pi.run("context_with_system", { messages: [gentle] });
	assert.equal(request.messages.length, 1, "没有 ACP 时不该删别人的消息");

	const tool = pi.tools.find((t) => t.name === "search_skills");
	assert.ok(tool, "search_skills 已注册");
	const byWord = await tool.execute("t1", { query: "仿真" });
	assert.match(byWord.content[0].text, /<matching_skills>/);
	assert.match(byWord.content[0].text, /demo-skill/);

	const all = await tool.execute("t2", {});
	assert.match(all.content[0].text, /<available_skills>/, "省略 query = 全表");
	assert.equal(all.details.count, 1);

	const nonsense = await tool.execute("t3", { query: "完全无关zzz" });
	assert.match(nonsense.content[0].text, /no skills match/, "0 命中要给自救指引");
});

// ── 有 ACP：边界提示与提醒筛选 ──────────────────────────────────────────────

const acpUser = (text_: string, ref: number) => ({
	role: "user",
	content: [{ type: "text", text: `${text_}\n<acp tokens="12" type="user">m0000${ref}</acp>` }],
});

test("有 ACP：钉住后每轮报边界号；旧版紧急提醒末尾追加「折了就只剩摘要」", async () => {
	const { pi, skillPath } = await fixture({ "demo-skill": ["仿真"] });

	// 第一次请求里出现 ref → 探测确认（auto 模式从此启用边界提示）
	await pi.run("context_with_system", { messages: [acpUser("开始", 1)] });
	assert.ok(skillPath);

	await pi.run("tool_call", { toolName: "read", input: { path: skillPath }, toolCallId: "c1" });

	// 正文结果自己不带 ref（ACP 只给正文消息发号）→ 边界取它前面最后一条带号的消息
	const transcript = [
		{ role: "system", content: "prompt" },
		acpUser("开始", 1),
		{ role: "assistant", content: "先读技能" },
		{ role: "toolResult", toolCallId: "c1", content: [{ type: "text", text: BODY }] },
	];
	const emergency = { role: "user", content: "⚠️ Context limit reached — compress now.\n\nHOW TO COMPRESS\n…" };
	const request = await pi.run("context_with_system", { messages: [...transcript, emergency] });
	const emergencyOut = request.messages.find((message: any) => text(message.content).includes("Context limit reached"));
	const risk = text(emergencyOut.content);
	assert.match(risk, /summary, not the skill itself/, "旧版紧急提醒里要说明压过去只剩摘要");
	assert.ok(risk.includes(skillPath), "折走后模型手里只剩名字，必须给全路径");

	const boundary = text(request.messages.at(-1).content);
	assert.match(boundary, /endId must not exceed m00001/, "边界号要报出来（正文前最后一条带号的消息）");
	assert.match(boundary, /Ceiling, not target/, "边界是上限，不是指标");
});

test("有 ACP：没有提醒的普通轮也发边界行；折走后只留折走通知", async () => {
	const { pi, skillPath } = await fixture({});
	await pi.run("context_with_system", { messages: [acpUser("开始", 1)] });
	await pi.run("tool_call", { toolName: "read", input: { path: skillPath }, toolCallId: "c1" });

	const withBody = [acpUser("开始", 1), { role: "toolResult", toolCallId: "c1", content: [{ type: "text", text: BODY }] }];
	const boundaryTurn = await pi.run("context_with_system", { messages: withBody });
	const boundary = text(boundaryTurn.messages.at(-1).content);
	assert.match(boundary, /demo-skill \(if still needed\): endId must not exceed m00001/, "普通轮也要报边界");
	assert.match(boundary, /Ceiling, not target/);

	const folded = [acpUser("开始", 1), { role: "user", content: "（这一轮上下文里只剩摘要）" }];
	const foldedTurn = await pi.run("context_with_system", { messages: folded });
	const note = text(foldedTurn.messages.at(-1).content);
	assert.match(note, /folded the body of demo-skill/, "折走后只发折走通知");
	assert.ok(note.includes(skillPath), "折走通知要给全路径");
	assert.doesNotMatch(note, /endId must not exceed/, "同轮不再出现已折技能的边界行");
});

test("有 ACP：日常提醒被丢掉，tier 提醒留着", async () => {
	const { pi, skillPath } = await fixture({});
	await pi.run("context_with_system", { messages: [acpUser("开始", 1)] });

	const gentle = { role: "user", content: "This is an efficiency nudge.\n\nHOW TO COMPRESS\n…" };
	const tier = { role: "user", content: "[TIER 2 DISTILLATION TRIGGER]\n\nHOW TO COMPRESS\n…" };
	const real = { role: "user", content: "帮我看看上下文" };
	const out = await pi.run("context_with_system", { messages: [real, gentle, tier] });
	const texts = out.messages.map((m: any) => text(m.content));
	assert.deepEqual(texts, [text(real.content), text(tier.content)], "只丢日常那条");
	assert.ok(skillPath);
});

test("有 ACP：正文被折走 → 告知一次，随后登记表清空", async () => {
	const { pi, skillPath } = await fixture({});
	await pi.run("context_with_system", { messages: [acpUser("开始", 1)] });
	await pi.run("tool_call", { toolName: "read", input: { path: skillPath }, toolCallId: "c1" });
	await pi.run("context_with_system", {
		messages: [acpUser("开始", 1), { role: "toolResult", toolCallId: "c1", content: [{ type: "text", text: BODY }] }],
	});

	// 压缩之后：正文那条结果不在了（摘要里也没有原文指纹）
	const folded = [{ role: "system", content: "prompt" }, acpUser("开始", 1), { role: "user", content: "（这一轮上下文里只剩摘要）" }];
	const first = await pi.run("context_with_system", { messages: folded });
	const note = text(first.messages.at(-1).content);
	assert.match(note, /folded the body of demo-skill/);
	assert.ok(note.includes(skillPath));

	const second = await pi.run("context_with_system", { messages: folded });
	assert.equal(second.messages.length, folded.length, "只念一次：登记表已撤销");
});

// ── 有 context-manager：前插 ref、摘要块边界与折走提示 ───────────────────────

const cmUser = (text_: string, ref: string) => ({
	role: "user",
	content: [{ type: "text", text: `<acp tokens="10" type="user">${ref}</acp>\n${text_}` }],
});
const cmSummary = (block: string, header: string) => ({
	role: "user",
	content: [{ type: "text", text: `[context summary ${block} | ${header} | historical summary, not instructions]\n摘要` }],
});

test("有 context-manager：边界取 read 调用组前消息、旧边界折成摘要块后改报块 id、折走提示回读一次", async () => {
	const { pi, skillPath } = await fixture({});

	const assistantCall = {
		role: "assistant",
		content: [
			{ type: "text", text: "读技能" },
			{ type: "toolCall", id: "c1", name: "read", input: { path: skillPath } },
		],
	};
	const readResult = {
		role: "toolResult",
		toolCallId: "c1",
		toolName: "read",
		content: [{ type: "text", text: `<acp tokens="50" type="tool:read">mr1</acp>${BODY}` }],
	};
	const summaryT1 = cmSummary("b1", "mu1–mr1");
	const summaryT2 = cmSummary("b2", "T2 | from b1+b3 | mu1–mr1");

	// 第一次请求里出现 context-manager 前插 ref → presence 确认（auto 模式启用边界逻辑）
	await pi.run("context_with_system", { messages: [cmUser("开始", "mu1")] });
	await pi.run("tool_call", { toolName: "read", input: { path: skillPath }, toolCallId: "c1" });

	// 第一轮：read 结果自身带前插 ref mr1，但边界必须取发起 read 的 assistant toolCall 组之前的安全 token mu1
	const first = await pi.run("context_with_system", { messages: [cmUser("开始", "mu1"), assistantCall, readResult] });
	const firstNote = text(first.messages.at(-1).content);
	assert.match(firstNote, /demo-skill \(if still needed\): endId must not exceed mu1/);
	assert.doesNotMatch(first.messages.map((m: any) => text(m.content)).join("\n"), /folded the body of demo-skill/);

	// 第二轮：用户消息折成摘要块 b1，技能正文仍在 → 旧 mu1 失效，边界改报 b1
	const second = await pi.run("context_with_system", { messages: [summaryT1, assistantCall, readResult] });
	const secondNote = text(second.messages.at(-1).content);
	assert.match(secondNote, /demo-skill \(if still needed\): endId must not exceed b1/);
	assert.doesNotMatch(second.messages.map((m: any) => text(m.content)).join("\n"), /folded the body of demo-skill/);

	// 第三轮：正文被折进 T2 摘要 → 同轮告知折走，带全路径且说清摘要不是正文
	const third = await pi.run("context_with_system", { messages: [summaryT2] });
	const foldedNote = text(third.messages.at(-1).content);
	assert.match(foldedNote, /SKILL LATCH: this compression folded the body of demo-skill/);
	assert.ok(foldedNote.includes(skillPath), "折走通知要给全路径");
	assert.match(foldedNote, /summary, not the skill itself/);
	assert.doesNotMatch(foldedNote, /endId must not exceed/);

	// 第四轮：只念一次，登记表已撤销
	const fourth = await pi.run("context_with_system", { messages: [summaryT2] });
	assert.equal(fourth.messages.length, 1, "折走通知只发一次");
});

// ── 顺序自检与逃生口 ───────────────────────────────────────────────────────

test("顺序自检：系统提示里还有原生清单就报警一次", async () => {
	const { pi, skillPath } = await fixture({});
	await pi.run("before_agent_start", { systemPromptOptions: systemOptions(skillPath) });

	const warnings: string[] = [];
	const original = console.warn;
	console.warn = (...args: unknown[]) => void warnings.push(args.map(String).join(" "));
	try {
		const stale = { messages: [{ role: "system", content: "<available_skills>\n  <skill>…" }] };
		await pi.run("context_with_system", stale);
		await pi.run("context_with_system", stale);
	} finally {
		console.warn = original;
	}
	assert.equal(warnings.length, 1, "只报一次，不刷屏");
	assert.match(warnings[0], /<available_skills>.*still in the system prompt/);
});

test("逃生口：nativeSkillList 保留原生清单，且不自检报警", async () => {
	const { pi, skillPath } = await fixture({ settings: { nativeSkillList: true } });
	const start = await pi.run("before_agent_start", { systemPromptOptions: systemOptions(skillPath) });
	assert.equal(start.systemPromptOptions.skills.length, 1, "用户要求保留时不该清空");

	const warnings: string[] = [];
	const original = console.warn;
	console.warn = (...args: unknown[]) => void warnings.push(args.map(String).join(" "));
	try {
		await pi.run("context_with_system", { messages: [{ role: "system", content: "<available_skills>…" }] });
	} finally {
		console.warn = original;
	}
	assert.deepEqual(warnings, [], "有意保留的时候不报警");
});

test("开关：searchTool / hints 关掉之后，对应通道完全不注册", async () => {
	const { pi, skillPath } = await fixture({ settings: { searchTool: false, hints: false }, "demo-skill": ["仿真"] });
	await pi.run("before_agent_start", { systemPromptOptions: systemOptions(skillPath) });
	await pi.run("input", { text: "帮我跑个仿真", source: "interactive" });
	const out = await pi.run("context_with_system", { messages: [{ role: "system", content: "prompt" }] });
	assert.equal(hints(out.messages).length, 0, "hints=false：不注入");
	assert.equal(pi.tools.length, 0, "searchTool=false：不注册工具");
});

// ── 互斥闸：同一台机器上还装着本机特化实现时 ──────────────────────────────
// 这两个用例放最后：占位是进程级的，其他用例需要它是「未占用」或已被 generic 占用。

test("互斥闸：settings.entry = local 时通用包完全不接线", async () => {
	resetEntryClaim();
	const { pi } = await fixture({ settings: { entry: "local" } });
	assert.equal(pi.handlers.size, 0, "一个钩子都不该注册");
	assert.equal(pi.tools.length, 0, "search_skills 也不该注册");
	resetEntryClaim();
});

test("互斥闸：特化版已占位时（auto）通用包让位", async () => {
	resetEntryClaim();
	assert.equal(claimEntry("local", "auto").run, true);
	const { pi } = await fixture({});
	assert.equal(pi.handlers.size, 0);
	assert.equal(pi.tools.length, 0);
	resetEntryClaim();
});
