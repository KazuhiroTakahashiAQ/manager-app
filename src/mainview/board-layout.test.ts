import { describe, expect, test } from "bun:test";
import { CARD_IDS, collapseTo1, defaultLayout, moveCard, normalize, parseLayout, serializeLayout } from "./board-layout";

const ids = ["a", "b", "c", "d"];

describe("parseLayout", () => {
	test("既定は 1 列で、自己改善 → WBS → ブリーフ → 実行状況", () => {
		expect(defaultLayout()).toEqual([[...CARD_IDS]]);
		expect(CARD_IDS.slice(0, 5)).toEqual(["selfmgr", "gantt", "brief", "runs", "running"]);
	});
	test("壊れた値・null・形違いは既定", () => {
		for (const raw of [null, "", "{", "null", "{}", "[]", "[1]", '[["a"],"b"]', '[["a"],["b"],["c"]]']) expect(parseLayout(raw, ids)).toEqual([ids]);
	});
	test("保存した並びを読み、欠けた ID を左列の末尾に補う", () => {
		expect(parseLayout('[["b","a"],["d"]]', ids)).toEqual([["b", "a", "c"], ["d"]]);
	});
	test("未知・重複・非文字列は捨てる。空の列は消える", () => {
		expect(parseLayout('[["a","zzz","a",5],["b"]]', ids)).toEqual([["a", "c", "d"], ["b"]]);
		expect(parseLayout('[[],["c","a"]]', ids)).toEqual([["c", "a", "b", "d"]]);
		expect(parseLayout('[["zzz"],[]]', ids)).toEqual([ids]);
	});
	test("serialize と往復できる", () => {
		const l = [["a", "c"], ["b", "d"]];
		expect(parseLayout(serializeLayout(l), ids)).toEqual(l);
	});
});

describe("moveCard", () => {
	test("同じ列の中で動かす（位置は自分を除いた列での位置）", () => {
		expect(moveCard([ids], "a", 0, 2)).toEqual([["b", "c", "a", "d"]]);
		expect(moveCard([ids], "d", 0, 0)).toEqual([["d", "a", "b", "c"]]);
	});
	test("右列へ移す（1 列なら新しい列ができる）", () => {
		expect(moveCard([ids], "b", 1, 0)).toEqual([["a", "c", "d"], ["b"]]);
	});
	test("列をまたぐ。元の列が空になれば列が消えて 1 列に戻る", () => {
		expect(moveCard([["a", "b"], ["c"]], "c", 0, 1)).toEqual([["a", "c", "b"]]);
		expect(moveCard([["a"], ["b", "c"]], "a", 1, 5)).toEqual([["b", "c", "a"]]);
	});
	test("範囲外は端へ。3 列目は作らない。未知の id は何もしない", () => {
		expect(moveCard([["a"], ["b"]], "a", 9, 0)).toEqual([["a", "b"]]);
		expect(moveCard([["a", "b"], ["c"]], "a", 0, -3)).toEqual([["a", "b"], ["c"]]);
		expect(moveCard([ids], "zzz", 1, 0)).toEqual([ids]);
	});
	test("元の配列は変えない", () => {
		const l = [["a", "b"], ["c"]];
		moveCard(l, "a", 1, 0);
		expect(l).toEqual([["a", "b"], ["c"]]);
	});
});

describe("normalize / collapseTo1", () => {
	test("空の列を除く", () => expect(normalize([[], ["a"]])).toEqual([["a"]]));
	test("狭い幅は左 → 右の順に 1 列", () => expect(collapseTo1([["a", "c"], ["b"]])).toEqual([["a", "c", "b"]]));
});
