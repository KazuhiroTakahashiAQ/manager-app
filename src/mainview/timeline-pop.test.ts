import { describe, expect, test } from "bun:test";
import { placePopup, splitPop } from "./timeline-pop";

const view = { w: 1000, h: 800 };
const size = { w: 200, h: 100 };

describe("placePopup", () => {
	test("ポインタの右下に出す", () => expect(placePopup(100, 100, size, view)).toEqual({ left: 112, top: 112 }));
	test("右端・下端で切れるときは反対側へ", () => {
		expect(placePopup(900, 100, size, view)).toEqual({ left: 688, top: 112 });
		expect(placePopup(100, 750, size, view)).toEqual({ left: 112, top: 638 });
	});
	test("反対側も足りなければ画面内に収める。大きすぎるときは左上", () => {
		expect(placePopup(10, 10, { w: 990, h: 790 }, view)).toEqual({ left: 8, top: 8 });
		const p = placePopup(990, 790, size, view);
		expect(p.left + size.w).toBeLessThanOrEqual(view.w - 8);
		expect(p.top + size.h).toBeLessThanOrEqual(view.h - 8);
	});
});

describe("splitPop", () => {
	test("1 行目を見出しに、残りは空行を詰めて本文に", () => {
		expect(splitPop("09:00-10:00 会議\n\nメモ\nリンク")).toEqual({ head: "09:00-10:00 会議", rest: "メモ\nリンク" });
		expect(splitPop("")).toEqual({ head: "", rest: "" });
		expect(splitPop("だけ")).toEqual({ head: "だけ", rest: "" });
	});
});
