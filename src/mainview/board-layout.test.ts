import { describe, expect, test } from "bun:test";
import { CARD_IDS, collapseTo1, colsToRows, defaultLayout, moveCard, normalize, parseLayout, pickDrop, serializeLayout } from "./board-layout";

const ids = ["a", "b", "c", "d"];
const one = ids.map((i) => [i]);

describe("parseLayout", () => {
	test("既定は 1 枚 1 行で、自己改善 → WBS → ブリーフ → 実行状況", () => {
		expect(defaultLayout()).toEqual(CARD_IDS.map((i) => [i]));
		expect(CARD_IDS.slice(0, 5)).toEqual(["selfmgr", "gantt", "brief", "runs", "running"]);
	});
	test("壊れた値・null・形違いは既定", () => {
		for (const raw of [null, "", "{", "null", "{}", "[]", "[1]", '[["a"],"b"]', '[["a"],["b"],["c"]]', '{"v":2}', '{"v":2,"rows":[]}']) expect(parseLayout(raw, ids)).toEqual(one);
	});
	test("新形式を読み、欠けた ID は末尾に 1 枚 1 行で補う", () => {
		expect(parseLayout('{"v":2,"rows":[["b","a"],["d"]]}', ids)).toEqual([["b", "a"], ["d"], ["c"]]);
	});
	test("旧形式（列ごと）は行に変換できる。1 列の旧既定は 1 枚 1 行になる", () => {
		expect(parseLayout('[["b","a","c"],["d"]]', ids)).toEqual([["b", "d"], ["a"], ["c"]]);
		expect(parseLayout('[["a","b","c","d"]]', ids)).toEqual(one);
		expect(colsToRows([["a", "c"], ["b"]])).toEqual([["a", "b"], ["c"]]);
	});
	test("未知・重複・非文字列は捨てる。空の行は消える。3 枚の行は 2 枚ずつに分ける", () => {
		expect(parseLayout('{"v":2,"rows":[["a","zzz","a",5],[],["b"]]}', ids)).toEqual([["a"], ["b"], ["c"], ["d"]]);
		expect(parseLayout('{"v":2,"rows":[["a","b","c"]]}', ids)).toEqual([["a", "b"], ["c"], ["d"]]);
		expect(parseLayout('{"v":2,"rows":[["zzz"]]}', ids)).toEqual(one);
	});
	test("serialize と往復できる", () => {
		const l = [["a", "c"], ["b"], ["d"]];
		expect(parseLayout(serializeLayout(l), ids)).toEqual(l);
	});
});

describe("moveCard", () => {
	test("新しい行へ（行番号は自分を除いた並びでの位置）", () => {
		expect(moveCard(one, "a", { kind: "new", at: 2 })).toEqual([["b"], ["c"], ["a"], ["d"]]);
		expect(moveCard(one, "d", { kind: "new", at: 0 })).toEqual([["d"], ["a"], ["b"], ["c"]]);
	});
	test("1 枚の行の左右に入って 2 列になる。行番号は自分を除いた番号", () => {
		expect(moveCard(one, "d", { kind: "join", row: 0, side: "right" })).toEqual([["a", "d"], ["b"], ["c"]]);
		expect(moveCard(one, "a", { kind: "join", row: 0, side: "left" })).toEqual([["a", "b"], ["c"], ["d"]]);
	});
	test("2 枚の行へ join すると、その下に新しい行を作る（3 列目は作れない）", () => {
		expect(moveCard([["a", "b"], ["c"]], "c", { kind: "join", row: 0, side: "left" })).toEqual([["a", "b"], ["c"]]);
	});
	test("元の行が空になれば行が消える。2 枚の行から 1 枚抜くと残りは幅いっぱい", () => {
		expect(moveCard([["a", "b"], ["c"]], "b", { kind: "new", at: 5 })).toEqual([["a"], ["c"], ["b"]]);
	});
	test("範囲外は端へ。未知の id は何もしない。元の配列は変えない", () => {
		expect(moveCard(one, "a", { kind: "new", at: -3 })).toEqual(one);
		expect(moveCard(one, "zzz", { kind: "new", at: 0 })).toEqual(one);
		const l = [["a", "b"], ["c"]];
		moveCard(l, "a", { kind: "new", at: 1 });
		expect(l).toEqual([["a", "b"], ["c"]]);
	});
	test("どんな移動でも 1 行は最大 2 枚", () => {
		let l = one;
		for (const id of ids) l = moveCard(l, id, { kind: "join", row: 0, side: "right" });
		expect(l.every((r) => r.length <= 2)).toBe(true);
		expect(l.flat().sort()).toEqual(ids);
	});
});

describe("pickDrop", () => {
	const box = (top: number, n: number) => ({ top, bottom: top + 100, left: 0, right: 200, n });
	test("行なしは先頭", () => expect(pickDrop([], 0, 0)).toEqual({ kind: "new", at: 0 }));
	test("1 枚の行の中ほどは左右へ join", () => {
		expect(pickDrop([box(0, 1)], 50, 50)).toEqual({ kind: "join", row: 0, side: "left" });
		expect(pickDrop([box(0, 1)], 150, 50)).toEqual({ kind: "join", row: 0, side: "right" });
	});
	test("1 枚の行の上下の縁は前後の新しい行", () => {
		expect(pickDrop([box(0, 1)], 150, 10)).toEqual({ kind: "new", at: 0 });
		expect(pickDrop([box(0, 1)], 150, 90)).toEqual({ kind: "new", at: 1 });
	});
	test("2 枚の行は join できず、中心線で前後", () => {
		expect(pickDrop([box(0, 2)], 50, 40)).toEqual({ kind: "new", at: 0 });
		expect(pickDrop([box(0, 2)], 50, 60)).toEqual({ kind: "new", at: 1 });
	});
	test("行の外は最も近い境目", () => {
		const rows = [box(0, 1), box(120, 1)];
		expect(pickDrop(rows, 0, -50)).toEqual({ kind: "new", at: 0 });
		expect(pickDrop(rows, 0, 110)).toEqual({ kind: "new", at: 1 });
		expect(pickDrop(rows, 0, 900)).toEqual({ kind: "new", at: 2 });
	});
});

describe("normalize / collapseTo1", () => {
	test("空の行を除く", () => expect(normalize([[], ["a"]])).toEqual([["a"]]));
	test("狭い幅は左 → 右の順に 1 枚 1 行", () => expect(collapseTo1([["a", "c"], ["b"]])).toEqual([["a"], ["c"], ["b"]]));
});
