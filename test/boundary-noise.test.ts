import assert from "node:assert/strict";
import { test } from "node:test";

import { isBoundaryNoise, muteBoundaryNoise } from "../src/lib/boundary-noise.ts";

// pi 只在"有扩展挂了 turn_end"时才打这一行；billion-context 与 pi-lens 都挂，所以它跟本包无关。
test("isBoundaryNoise：只认那一行，别的 error 原样放行", () => {
	assert.equal(
		isBoundaryNoise(
			"Extension error (<boundary>): turn_end could not resolve the persisted assistant entry ID",
		),
		true,
	);
	// 带颜色码也认（pi 的 print 模式会给 "Extension error" 上色）
	assert.equal(isBoundaryNoise("\u001b[31mExtension error (<boundary>)\u001b[0m: turn_end could not resolve"), true);
	assert.equal(isBoundaryNoise("Extension error (pi-lens): something else broke"), false);
	assert.equal(isBoundaryNoise("turn_end could not resolve"), false);
	assert.equal(isBoundaryNoise(""), false);
});

test("muteBoundaryNoise：吞掉那一行，其他仍旧输出，且重复调用只包一层", () => {
	const original = console.error;
	const seen: string[] = [];
	console.error = (...args: unknown[]) => {
		seen.push(args.map(String).join(" "));
	};
	try {
		muteBoundaryNoise();
		muteBoundaryNoise();
		console.error("Extension error (<boundary>): turn_end could not resolve the persisted assistant entry ID");
		console.error("Extension error (skill-latch): 真正的问题要能看见");
		assert.deepEqual(seen, ["Extension error (skill-latch): 真正的问题要能看见"]);
	} finally {
		console.error = original;
	}
});
