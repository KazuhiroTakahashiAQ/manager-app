import { describe, expect, test } from "bun:test";
import { addBlock, assignLanes, deltaMinutes, dragRange, minutesFromPointer, pctOfDay, wrapRange, formatLine, goalRange, moveRange, normHm, parseBlocks, removeBlock, resizeEnd, safeTitle, snapMin, suggestBlocks, suggestName, updateBlock, validate, yymmdd } from "./timeblock";

const note = `---
mindmap-plugin: basic
---

## Goal
- キャリブレ依頼
    - [Gemini](https://x.test)

- [ ] 09:00 - 09:30 [[朝の準備]]
- [x] 10:00 - 10:30 [[終わった]]


## ToDo
- [ ] 13:00 - 14:00 [[ToDo の中のは対象外]]

## Memo
`;
const ok = (r: { ok: boolean; md?: string }) => (r as { md: string }).md;

describe("parse / goalRange", () => {
	test("Goal 配下の行だけ読む（ToDo の中の同じ記法は読まない）。完了も読む", () => {
		expect(parseBlocks(note).map((b) => [b.start, b.end, b.title, b.done])).toEqual([["09:00", "09:30", "朝の準備", false], ["10:00", "10:30", "終わった", true]]);
		expect(goalRange(note.split("\n"))).toMatchObject({ head: 4, from: 5 });
	});
	test("Goal 見出しが無ければ空", () => {
		expect(parseBlocks("## ToDo\n- [ ] 09:00 - 09:30 [[x]]\n")).toEqual([]);
		expect(goalRange(["# a"])).toBeNull();
	});
	test("9:05 のような 1 桁の時も読む", () => expect(parseBlocks("## Goal\n- [ ] 9:05 - 9:30 [[a]]\n")[0]).toMatchObject({ start: "09:05" }));
});

describe("addBlock", () => {
	test("Goal 配下の最後の内容行の次（次の見出しの手前の空行は残す）。ほかは 1 文字も変えない", () => {
		const r = ok(addBlock(note, { start: "13:15", end: "13:35", title: "ここ" }));
		const lines = r.split("\n");
		expect(lines[10]).toBe("- [ ] 13:15 - 13:35 [[ここ]]");
		expect(lines[11]).toBe("");
		expect(r.replace("- [ ] 13:15 - 13:35 [[ここ]]\n", "")).toBe(note);
	});
	test("Goal の見出しが無ければ最初の見出しの手前に作る（frontmatter の後）", () => {
		const r = ok(addBlock("---\na: 1\n---\n\n## ToDo\nx\n", { start: "09:00", end: "09:15", title: "a" }));
		expect(r).toBe("---\na: 1\n---\n\n## Goal\n- [ ] 09:00 - 09:15 [[a]]\n\n## ToDo\nx\n");
	});
	test("ファイルが空（無い）なら人の DailyNote と同じ見出し構成で作る", () => {
		expect(ok(addBlock("", { start: "09:00", end: "09:15", title: "a" }))).toStartWith("## Goal\n- [ ] 09:00 - 09:15 [[a]]\n");
	});
	test("不正な入力は書かない", () => {
		for (const b of [{ start: "9", end: "10:00", title: "a" }, { start: "10:00", end: "09:00", title: "a" }, { start: "09:00", end: "10:00", title: " " }, { start: "09:00", end: "10:00", title: "a]]b" }]) expect(addBlock(note, b).ok).toBe(false);
	});
});

describe("updateBlock / removeBlock", () => {
	const key = { start: "09:00", end: "09:30", title: "朝の準備" };
	test("時間変更・タイトル変更は、その行だけ書き換える", () => {
		const t = ok(updateBlock(note, key, { start: "09:15", end: "10:00", title: "朝の準備" }));
		expect(t).toBe(note.replace("09:00 - 09:30", "09:15 - 10:00"));
		const t2 = ok(updateBlock(note, key, { ...key, title: "新しい名前" }));
		expect(t2).toBe(note.replace("[[朝の準備]]", "[[新しい名前]]"));
	});
	test("削除は行だけ消す", () => expect(ok(removeBlock(note, key))).toBe(note.replace("- [ ] 09:00 - 09:30 [[朝の準備]]\n", "")));
	test("見つからなければ何もしない（外で編集された）。完了行・ToDo の中は対象外", () => {
		expect(updateBlock(note, { ...key, title: "無い" }, key)).toMatchObject({ ok: false });
		expect(removeBlock(note, { start: "10:00", end: "10:30", title: "終わった" })).toMatchObject({ ok: false, reason: expect.stringContaining("完了") });
		expect(removeBlock(note, { start: "13:00", end: "14:00", title: "ToDo の中のは対象外" })).toMatchObject({ ok: false });
		expect(removeBlock("## ToDo\n", key)).toMatchObject({ ok: false });
	});
	test("同じ行が複数あれば先頭の 1 件だけ", () => {
		const two = "## Goal\n- [ ] 09:00 - 09:30 [[a]]\n- [ ] 09:00 - 09:30 [[a]]\n";
		expect(ok(removeBlock(two, { start: "09:00", end: "09:30", title: "a" }))).toBe("## Goal\n- [ ] 09:00 - 09:30 [[a]]\n");
	});
	test("行末の空白・インデントは保つ", () => {
		const m = "## Goal\n  - [ ] 09:00 - 09:30 [[a]]  \n";
		expect(ok(updateBlock(m, { start: "09:00", end: "09:30", title: "a" }, { start: "10:00", end: "10:30", title: "a" }))).toBe("## Goal\n  - [ ] 10:00 - 10:30 [[a]]  \n");
	});
});

describe("カレンダー提案", () => {
	const ev = [{ start: "10:00", end: "11:00", title: "会議/A" }, { start: "12:00", end: "12:30", title: "辞退した", status: "辞退" }, { start: "13:00", end: "13:30", title: "済み" }];
	test("yymmdd・ノート名の先頭に日付。使えない文字は除く", () => {
		expect(yymmdd("2026-11-30")).toBe("261130");
		expect(suggestName("2026-11-30", "会議/A: #x")).toBe("261130 会議 A x");
		expect(safeTitle("a|b[c]")).toBe("a b c");
	});
	test("DailyNote にまだ無い予定だけ。辞退は除く", () => {
		const r = suggestBlocks(ev, [{ title: "261130 済み" }], "2026-11-30");
		expect(r).toEqual([{ start: "10:00", end: "11:00", title: "261130 会議 A" }]);
	});
	test("時刻不正・同一の重複は除く", () => {
		expect(suggestBlocks([{ start: "x", end: "10:00", title: "a" }, { start: "10:00", end: "10:00", title: "b" }], [], "2026-11-30")).toEqual([]);
		expect(suggestBlocks([ev[0]!, ev[0]!], [], "2026-11-30")).toHaveLength(1);
	});
});

describe("時間の操作", () => {
	test("15 分刻み。移動は長さを保ち、日の端で止まる", () => {
		expect(snapMin(7)).toBe(0);
		expect(snapMin(8)).toBe(15);
		expect(moveRange(540, 600, 20)).toEqual({ start: 555, end: 615 });
		expect(moveRange(0, 60, -100)).toEqual({ start: 0, end: 60 });
		expect(moveRange(1380, 1440, 200)).toEqual({ start: 1380, end: 1440 });
	});
	test("リサイズは最小 15 分、24:00 まで。空き時間のドラッグは向きに依らない", () => {
		expect(resizeEnd(540, 600, -200)).toEqual({ start: 540, end: 555 });
		expect(resizeEnd(540, 600, 9999)).toEqual({ start: 540, end: 1440 });
		expect(dragRange(600, 540)).toEqual({ start: 540, end: 600 });
		expect(dragRange(600, 601)).toEqual({ start: 600, end: 615 });
	});
	test("normHm / validate / formatLine", () => {
		expect(normHm("9:05")).toBe("09:05");
		expect(normHm("24:00")).toBe("24:00");
		expect(normHm("25:00")).toBeNull();
		expect(normHm("9:60")).toBeNull();
		expect(validate({ start: "09:00", end: "10:00", title: "a" })).toBeNull();
		expect(formatLine({ start: "9:15", end: "9:35", title: " x " })).toBe("- [ ] 09:15 - 09:35 [[x]]");
	});
	test("重なりは lane を分ける", () => expect(assignLanes([{ a: 0, b: 60 }, { a: 30, b: 90 }, { a: 60, b: 120 }])).toEqual([0, 1, 0]));
});

describe("座標変換（ポインタ ↔ 時刻）", () => {
	// レーンは 0:00〜24:00 の全高。縮尺 hpx のとき height = 24 * hpx。scrollTop だけ top が上へずれる
	const lane = (hpx: number, scroll: number, viewTop = 100) => ({ top: viewTop - scroll, height: 24 * hpx });
	const cases: [string, number, number][] = [["等倍 36px/時", 36, 0], ["等倍・スクロールあり", 36, 216], ["拡大 120px/時", 120, 0], ["拡大・スクロールあり", 120, 840], ["縮小 14px/時", 14, 0], ["縮小・スクロールあり", 14, 50]];
	for (const [name, hpx, scroll] of cases)
		test(`${name}: カーソルの時刻とブロックの位置が合う`, () => {
			const L = lane(hpx, scroll);
			for (const hour of [0, 6.25, 9, 13.5, 23.75]) {
				const y = L.top + hour * hpx; // その時刻の画面上の y
				expect(minutesFromPointer(y, L.top, L.height)).toBeCloseTo(hour * 60, 5);
				// 逆: ブロックを pctOfDay で置いたとき、その y に来る
				expect(L.top + (pctOfDay(hour * 60) / 100) * L.height).toBeCloseTo(y, 5);
			}
		});
	test("CSS zoom（矩形が倍率ぶん大きい）でも、矩形どうしの比なので合う。offsetHeight 由来の縮尺と混ぜるとずれる", () => {
		const zoom = 1.25;
		const hpx = 36;
		const L = { top: 100, height: 24 * hpx * zoom }; // 矩形は zoom 後
		const y = L.top + 9 * hpx * zoom;
		expect(minutesFromPointer(y, L.top, L.height)).toBeCloseTo(9 * 60, 5);
		const wrong = ((y - L.top) / hpx) * 60; // 旧: zoom 前の縮尺で割る
		expect(wrong).not.toBeCloseTo(9 * 60, 0);
	});
	test("移動量も同じ矩形の高さで割る。範囲外・不正値は丸める", () => {
		expect(deltaMinutes(36, 24 * 36)).toBeCloseTo(60);
		expect(deltaMinutes(NaN, 100)).toBe(0);
		expect(minutesFromPointer(-500, 0, 100)).toBe(0);
		expect(minutesFromPointer(500, 0, 100)).toBe(1440);
		expect(minutesFromPointer(5, 0, 0)).toBe(0);
	});
});

describe("15 分刻み", () => {
	test("wrapRange: 開始は切り捨て・終了は切り上げ。最小 15 分、0:00〜24:00", () => {
		expect(wrapRange(605, 650)).toEqual({ start: 600, end: 660 });
		expect(wrapRange(600, 600)).toEqual({ start: 600, end: 615 });
		expect(wrapRange(1435, 1440)).toEqual({ start: 1425, end: 1440 });
		expect(wrapRange(-5, 3)).toEqual({ start: 0, end: 15 });
	});
	test("作成のドラッグは、ドラッグした範囲を 15 分単位で包む", () => {
		expect(dragRange(9 * 60 + 7, 9 * 60 + 50)).toEqual({ start: 540, end: 600 });
		expect(dragRange(9 * 60 + 50, 9 * 60 + 7)).toEqual({ start: 540, end: 600 });
	});
	test("カレンダー提案の確定は、15 分刻みでない予定を外側へ丸めて包む", () => {
		const r = suggestBlocks([{ start: "10:05", end: "10:50", title: "会議" }, { start: "11:00", end: "11:30", title: "ちょうど" }], [], "2026-11-30");
		expect(r.map((x) => [x.start, x.end])).toEqual([["10:00", "11:00"], ["11:00", "11:30"]]);
	});
});

import { optionsWith, rangeLabel, TIME_OPTIONS } from "./timeblock";

describe("時刻の選択と検証", () => {
	test("15 分刻みの選択肢は 00:00〜24:00 の 97 個。すべて normHm を通る", () => {
		expect(TIME_OPTIONS).toHaveLength(97);
		expect(TIME_OPTIONS[0]).toBe("00:00");
		expect(TIME_OPTIONS.at(-1)).toBe("24:00");
		expect(TIME_OPTIONS.every((t) => normHm(t) === t)).toBe(true);
	});
	test("15 分刻みでない既存の値も選べる（順序は保つ）。不正値は足さない", () => {
		const o = optionsWith("13:10");
		expect(o).toHaveLength(98);
		expect(o.indexOf("13:10")).toBe(o.indexOf("13:00") + 1);
		expect(optionsWith("13:15")).toBe(TIME_OPTIONS);
		expect(optionsWith("zz")).toBe(TIME_OPTIONS);
	});
	test("終了 ≤ 開始は不正（保存しない）。select の値でも検証できる", () => {
		expect(validate({ start: "10:00", end: "10:00", title: "a" })).toContain("終了");
		expect(validate({ start: "10:15", end: "10:00", title: "a" })).toContain("終了");
		expect(validate({ start: "10:00", end: "10:15", title: "a" })).toBeNull();
		expect(validate({ start: "23:45", end: "24:00", title: "a" })).toBeNull();
	});
	test("rangeLabel", () => expect(rangeLabel(795, 815)).toBe("13:15 - 13:35"));
});
