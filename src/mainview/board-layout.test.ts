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

import { clampRatio, MIN_RATIO, parseRatios, pruneRatios, ratioFromPointer, ratioOf } from "./board-layout";

describe("ratios", () => {
	const rows = [["a", "b"], ["c"], ["d"]];
	test("ratios なしの既存保存値は読める（全部 50:50）", () => {
		expect(parseRatios('{"v":2,"rows":[["a","b"]]}', rows)).toEqual({});
		expect(parseRatios('[["a"],["b"]]', rows)).toEqual({});
		expect(parseRatios("{", rows)).toEqual({});
		expect(ratioOf(["a", "b"], {})).toBe(0.5);
		expect(ratioOf(["c"], {})).toBe(1);
	});
	test("serialize と往復できる。50:50 は保存しない", () => {
		const s = serializeLayout(rows, { "a|b": 0.7 });
		expect(JSON.parse(s)).toEqual({ v: 2, rows, ratios: { "a|b": 0.7 } });
		expect(parseRatios(s, rows)).toEqual({ "a|b": 0.7 });
		expect(serializeLayout(rows, { "a|b": 0.5 })).toBe(serializeLayout(rows));
	});
	test("最小幅に丸める。壊れた値は捨てる", () => {
		expect(clampRatio(0.01)).toBe(MIN_RATIO);
		expect(clampRatio(0.99)).toBe(1 - MIN_RATIO);
		expect(parseRatios('{"v":2,"rows":[],"ratios":{"a|b":0.01,"c|d":"x"}}', [["a", "b"], ["c", "d"]])).toEqual({ "a|b": MIN_RATIO });
	});
	test("組み合わせが変わった行・2 枚でなくなった行の比は捨てる", () => {
		expect(pruneRatios({ "a|b": 0.7 }, [["a"], ["b"]])).toEqual({});
		expect(pruneRatios({ "a|b": 0.7 }, [["a", "c"], ["b"]])).toEqual({});
		expect(pruneRatios({ "a|b": 0.7 }, [["c"], ["a", "b"]])).toEqual({ "a|b": 0.7 });
		const moved = moveCard(rows, "c", { kind: "join", row: 1, side: "right" });
		expect(pruneRatios({ "a|b": 0.7 }, moved)).toEqual({ "a|b": 0.7 });
	});
	test("ポインタ位置から比を求める（gap 12 を除く）", () => {
		expect(ratioFromPointer(106, 0, 212)).toBeCloseTo(0.5);
		expect(ratioFromPointer(0, 0, 212)).toBe(MIN_RATIO);
		expect(ratioFromPointer(999, 0, 212)).toBe(1 - MIN_RATIO);
	});
});

import { clampHeight, MIN_HEIGHT, parseHeights, pruneHeights, rowKey } from "./board-layout";

describe("heights", () => {
	const rows = [["a", "b"], ["c"]];
	test("heights なしの既存保存値は読める（全部自動）", () => {
		expect(parseHeights('{"v":2,"rows":[["a","b"]]}', rows)).toEqual({});
		expect(parseHeights('[["a"]]', rows)).toEqual({});
		expect(parseHeights("{", rows)).toEqual({});
	});
	test("serialize と往復できる。ratios と併存できる", () => {
		const s = serializeLayout(rows, { "a|b": 0.7 }, { "a|b": 300, c: 200 });
		expect(JSON.parse(s)).toEqual({ v: 2, rows, ratios: { "a|b": 0.7 }, heights: { "a|b": 300, c: 200 } });
		expect(parseHeights(s, rows)).toEqual({ "a|b": 300, c: 200 });
		expect(parseRatios(s, rows)).toEqual({ "a|b": 0.7 });
		expect(JSON.parse(serializeLayout(rows))).toEqual({ v: 2, rows });
	});
	test("最小高さに丸める。壊れた値は捨てる", () => {
		expect(clampHeight(10)).toBe(MIN_HEIGHT);
		expect(parseHeights('{"v":2,"rows":[],"heights":{"c":5,"a|b":"x"}}', rows)).toEqual({ c: MIN_HEIGHT });
	});
	test("組み合わせが変わった行の高さは捨てる。1 列に畳んだ行（ID 単独）は残る", () => {
		expect(rowKey(["a", "b"])).toBe("a|b");
		expect(pruneHeights({ "a|b": 300 }, [["a"], ["b"]])).toEqual({});
		expect(pruneHeights({ "a|b": 300 }, [["a", "c"], ["b"]])).toEqual({});
		expect(pruneHeights({ "a|b": 300 }, [["c"], ["a", "b"]])).toEqual({ "a|b": 300 });
		expect(pruneHeights({ a: 250, zzz: 250 }, rows)).toEqual({ a: 250 });
	});
});

import { autoRowHeight } from "./board-layout";

describe("autoRowHeight", () => {
	test("2 枚行は低い方の内容高", () => {
		expect(autoRowHeight([300, 500])).toBe(300);
		expect(autoRowHeight([500, 300.2])).toBe(301);
	});
	test("低い方が下限より低いときは MIN_HEIGHT。ただし高い方の内容高は超えない", () => {
		expect(autoRowHeight([40, 500])).toBe(MIN_HEIGHT);
		expect(autoRowHeight([40, 90])).toBe(90);
		expect(autoRowHeight([0, 0])).toBe(0);
	});
	test("2 枚でない行・不正値は null（内容に合わせる）", () => {
		expect(autoRowHeight([300])).toBeNull();
		expect(autoRowHeight([])).toBeNull();
		expect(autoRowHeight([1, 2, 3])).toBeNull();
		expect(autoRowHeight([NaN, 100])).toBeNull();
	});
});

import { autoRowHeightFolded, contentBottom } from "./board-layout";

describe("折りたたみと行の高さ", () => {
	test("contentBottom: 高さ 0（display:none）の子は数えない。折りたたんだカードは見出しの下端", () => {
		expect(contentBottom([{ top: 14, height: 30 }, { top: 0, height: 0 }])).toBe(44);
		expect(contentBottom([{ top: 14, height: 30 }, { top: 44, height: 200 }])).toBe(244);
		expect(contentBottom([{ top: 0, height: 0 }])).toBe(0);
		expect(contentBottom([])).toBe(0);
	});
	test("両方開いている: 低い方（従来どおり）", () => {
		expect(autoRowHeightFolded([{ h: 300, folded: false }, { h: 500, folded: false }])).toBe(300);
	});
	test("片方たたんでいる: 開いている方の内容高。たたんだ側（下限 120 未満）に潰されない", () => {
		expect(autoRowHeightFolded([{ h: 44, folded: true }, { h: 500, folded: false }])).toBe(500);
		expect(autoRowHeightFolded([{ h: 500, folded: false }, { h: 44, folded: true }])).toBe(500);
	});
	test("両方たたんでいる: 見出しの高い方（120 の下限なし）に詰まる", () => {
		expect(autoRowHeightFolded([{ h: 44, folded: true }, { h: 52, folded: true }])).toBe(52);
	});
	test("開閉で結果が変わる（開く→伸びる、閉じる→詰まる）", () => {
		const closed = autoRowHeightFolded([{ h: 44, folded: true }, { h: 52, folded: true }])!;
		const opened = autoRowHeightFolded([{ h: 300, folded: false }, { h: 52, folded: true }])!;
		expect(opened).toBeGreaterThan(closed);
	});
	test("2 枚でない・不正値は null", () => {
		expect(autoRowHeightFolded([{ h: 1, folded: false }])).toBeNull();
		expect(autoRowHeightFolded([{ h: NaN, folded: false }, { h: 1, folded: false }])).toBeNull();
	});
});

import { clearHeight } from "./board-layout";

describe("clearHeight（開閉で行の固定高さを解く）", () => {
	test("その行の固定だけ消す。元は変えない", () => {
		const h = { "a|b": 825, c: 120 };
		expect(clearHeight(h, "a|b")).toEqual({ c: 120 });
		expect(h).toEqual({ "a|b": 825, c: 120 });
	});
	test("固定が無ければ同じ参照（保存・再描画しない）", () => {
		const h = { c: 120 };
		expect(clearHeight(h, "zzz")).toBe(h);
	});
});

import { addCardAt, isMdId, isMdPath, mdId, mdPathOf, parseMdCards, removeCard } from "./board-layout";

describe("md カード", () => {
	const p = "/Users/x/vault/メモ.md";
	test("ID は md:<パス>。受けるのは絶対パスの .md だけ", () => {
		expect(mdId(p)).toBe(`md:${p}`);
		expect(isMdId(mdId(p))).toBe(true);
		expect(mdPathOf(mdId(p))).toBe(p);
		expect(isMdPath(p)).toBe(true);
		expect(isMdPath("rel/a.md")).toBe(false);
		expect(isMdPath("/a/b.txt")).toBe(false);
		expect(isMdPath("/a/B.MD")).toBe(true);
	});
	test("保存値の md は、重複・不正を捨てて読む。無い旧い値は空", () => {
		expect(parseMdCards(`{"v":2,"rows":[],"md":["${p}","${p}","rel.md",3,"/a.txt"]}`)).toEqual([p]);
		expect(parseMdCards('{"v":2,"rows":[["a"]]}')).toEqual([]);
		expect(parseMdCards("{")).toEqual([]);
		expect(parseMdCards("[]")).toEqual([]);
	});
	test("serialize と往復できる（md の ID も並びに残り、ids に渡せば読める）", () => {
		const layout = [["a"], [mdId(p), "b"]];
		const raw = serializeLayout(layout, {}, {}, [p]);
		expect(JSON.parse(raw).md).toEqual([p]);
		expect(parseLayout(raw, ["a", "b", mdId(p)])).toEqual(layout);
		expect(JSON.parse(serializeLayout(layout)).md).toBeUndefined();
	});
	test("追加: 末尾に足してから置き先へ。再ドロップは位置を変える（1 枚のまま）", () => {
		const l = addCardAt(one, mdId(p), { kind: "new", at: 1 });
		expect(l).toEqual([["a"], [mdId(p)], ["b"], ["c"], ["d"]]);
		const again = addCardAt(l, mdId(p), { kind: "join", row: 0, side: "right" });
		expect(again).toEqual([["a", mdId(p)], ["b"], ["c"], ["d"]]);
		expect(again.flat().filter((x) => x === mdId(p))).toHaveLength(1);
	});
	test("閉じる: カードを消し、空になった行も消える", () => {
		expect(removeCard([["a"], [mdId(p)], ["b"]], mdId(p))).toEqual([["a"], ["b"]]);
		expect(removeCard([["a", mdId(p)]], mdId(p))).toEqual([["a"]]);
	});
});

import { isTermCardId, parseTermCards, termCardId, termIdOf } from "./board-layout";

describe("ターミナルの読み取りミラーカード", () => {
	test("ID は term:<ターミナル id>。往復できる", () => {
		const id = "task:tasks/ウェビナー開催.md";
		expect(termCardId(id)).toBe(`term:${id}`);
		expect(isTermCardId(termCardId(id))).toBe(true);
		expect(isTermCardId("md:/a.md")).toBe(false);
		expect(termIdOf(termCardId(id))).toBe(id);
	});
	test("保存値の terms は重複・空・不正を捨てて読む。無い旧い値は空", () => {
		expect(parseTermCards('{"v":2,"rows":[],"terms":["main","main","",3,"system"]}')).toEqual(["main", "system"]);
		expect(parseTermCards('{"v":2,"rows":[["a"]]}')).toEqual([]);
		expect(parseTermCards("{")).toEqual([]);
		expect(parseTermCards("[]")).toEqual([]);
	});
	test("serialize に terms が入り、並びに同じ ID が残って読み戻せる。md と併存できる", () => {
		const layout = [["a"], [termCardId("main")]];
		const raw = serializeLayout(layout, {}, {}, [], ["main"]);
		expect(JSON.parse(raw).terms).toEqual(["main"]);
		expect(parseLayout(raw, ["a", termCardId("main")])).toEqual(layout);
		expect(JSON.parse(serializeLayout(layout)).terms).toBeUndefined();
		expect(parseTermCards(serializeLayout(layout, {}, {}, ["/x.md"], ["main"]))).toEqual(["main"]);
	});
	test("追加・閉じる・再ドロップ（addCardAt / removeCard は md と共通）", () => {
		const l = addCardAt([["a"], ["b"]], termCardId("main"), { kind: "join", row: 0, side: "right" });
		expect(l).toEqual([["a", termCardId("main")], ["b"]]);
		expect(addCardAt(l, termCardId("main"), { kind: "new", at: 5 })).toEqual([["a"], ["b"], [termCardId("main")]]);
		expect(removeCard(l, termCardId("main"))).toEqual([["a"], ["b"]]);
	});
});
