import { describe, expect, test } from "bun:test";
import { DEFAULT_HOUR_PX, fitHourPx, hlen, hy, MAX_HOUR_PX, MIN_HOUR_PX } from "./timeline-fit";

describe("fitHourPx", () => {
	test("高さに収まる縮尺（半 px 切り捨て）", () => {
		expect(fitHourPx(360, 12)).toEqual({ px: 30, scroll: false });
		expect(fitHourPx(400, 12)).toEqual({ px: 33, scroll: false });
	});
	test("上限・下限。下限を割るときは縦スクロール", () => {
		expect(fitHourPx(2000, 12)).toEqual({ px: MAX_HOUR_PX, scroll: false });
		expect(fitHourPx(120, 12)).toEqual({ px: MIN_HOUR_PX, scroll: true });
		expect(fitHourPx(MIN_HOUR_PX * 12, 12).scroll).toBe(false);
	});
	test("不正値は既定", () => {
		expect(fitHourPx(NaN, 12)).toEqual({ px: DEFAULT_HOUR_PX, scroll: false });
		expect(fitHourPx(300, 0)).toEqual({ px: DEFAULT_HOUR_PX, scroll: false });
		expect(fitHourPx(-50, 12).px).toBe(MIN_HOUR_PX);
	});
});

describe("CSS 値", () => {
	test("位置と高さは --hpx からの calc", () => {
		expect(hy(1.5)).toBe("calc(var(--hpx) * 1.5)");
		expect(hlen(0.5, 2, 16)).toBe("max(calc(var(--hpx) * 0.5 - 2px), 16px)");
	});
});

import { hoursFromScroll, scrollTopFor, VIEW_HOURS } from "./timeline-fit";

describe("表示範囲 6:00〜21:00", () => {
	test("基準は 15 時間", () => expect(VIEW_HOURS).toBe(15));
	test("スクロール位置は時刻で持ち、縮尺が変わっても保てる", () => {
		expect(scrollTopFor(6, 30)).toBe(180);
		expect(hoursFromScroll(180, 30)).toBe(6);
		expect(scrollTopFor(hoursFromScroll(180, 30), 20)).toBe(120);
		expect(hoursFromScroll(100, 0)).toBe(6);
		expect(scrollTopFor(-3, 30)).toBe(0);
	});
});

import { anchoredScrollTop, gestureFactor, wheelFactor, zoomHourPx, ZOOM_MAX, ZOOM_MIN } from "./timeline-fit";

describe("ピンチ拡縮", () => {
	test("縮尺は 12〜160 に丸める（自動の 16〜64 より広い）。不正な倍率は現状維持", () => {
		expect(zoomHourPx(36, 2)).toBe(72);
		expect(zoomHourPx(100, 5)).toBe(ZOOM_MAX);
		expect(zoomHourPx(20, 0.1)).toBe(ZOOM_MIN);
		expect(zoomHourPx(36, NaN)).toBe(36);
		expect(zoomHourPx(NaN, 2)).toBe(DEFAULT_HOUR_PX);
	});
	test("wheel: ピンチアウト（deltaY<0）で拡大、インで縮小。1 回の変化は 0.8〜1.25 倍", () => {
		expect(wheelFactor(-5)).toBeGreaterThan(1);
		expect(wheelFactor(5)).toBeLessThan(1);
		expect(wheelFactor(-1000)).toBe(1.25);
		expect(wheelFactor(1000)).toBe(0.8);
		expect(wheelFactor(NaN)).toBe(1);
	});
	test("gesture: 累積 scale の前回比", () => {
		expect(gestureFactor(1.5, 1.2)).toBeCloseTo(1.25);
		expect(gestureFactor(0, 1)).toBe(1);
	});
	test("拡縮してもカーソル位置の時刻が動かない", () => {
		// scrollTop 360px・縮尺 36px/時・カーソルは枠の上端から 90px → 12.5 時
		const top = anchoredScrollTop(360, 90, 36, 72);
		expect((top + 90) / 72).toBeCloseTo(12.5);
		expect(anchoredScrollTop(0, 0, 36, 72)).toBe(0);
		expect(anchoredScrollTop(10, 50, 36, 12)).toBeGreaterThanOrEqual(0);
		expect(anchoredScrollTop(100, 10, 0, 36)).toBe(100);
	});
});

import { laneColumns } from "./timeline-fit";

describe("laneColumns", () => {
	test("幅の合計は 100。左から隙間なく並ぶ", () => {
		const c = laneColumns(["cal", "tb", "act", "ag"]);
		expect(c.reduce((s, x) => s + x.width, 0)).toBeCloseTo(100);
		expect(c[1]!.left).toBeCloseTo(c[0]!.width);
		expect(c[3]!.left + c[3]!.width).toBeCloseTo(100);
	});
	test("出す列だけ。カレンダーは他より少し広い", () => {
		const c = laneColumns(["cal", "tb"]);
		expect(c.map((x) => x.key)).toEqual(["cal", "tb"]);
		expect(c[0]!.width).toBeGreaterThan(c[1]!.width);
		expect(laneColumns([])).toEqual([]);
	});
});

import { lineKind, lineLevel } from "./timeline-fit";

describe("時間の目盛り線", () => {
	test("縮尺で細かさが変わる（小さいと正時だけ、大きいと 15 分まで）", () => {
		expect(lineLevel(16)).toBe(1);
		expect(lineLevel(27.5)).toBe(1);
		expect(lineLevel(36)).toBe(2);
		expect(lineLevel(63)).toBe(2);
		expect(lineLevel(64)).toBe(4);
		expect(lineLevel(160)).toBe(4);
		expect(lineLevel(NaN)).toBe(1);
	});
	test("線の種類: 正時 > 30 分 > 15 分。細かさに応じて間引く", () => {
		expect(lineKind(540, 1)).toBe("hour");
		expect(lineKind(570, 1)).toBeNull();
		expect(lineKind(570, 2)).toBe("half");
		expect(lineKind(555, 2)).toBeNull();
		expect(lineKind(555, 4)).toBe("quarter");
		expect(lineKind(550, 4)).toBeNull();
		expect(lineKind(0, 1)).toBe("hour");
	});
});

import { linesGradient } from "./timeline-fit";

describe("linesGradient（目盛り線は 1 枚の背景）", () => {
	test("レベル 1: 正時の線だけ", () => expect(linesGradient(1)).toBe("linear-gradient(to bottom, var(--tl-hour) 0 1px, transparent 1px)"));
	test("レベル 2・4: 30 分・15 分の線を同じグラデーションの中に置く（層を重ねない）", () => {
		const g2 = linesGradient(2);
		expect(g2.match(/linear-gradient/g)).toHaveLength(1);
		expect(g2).toContain("--tl-half");
		expect(g2).not.toContain("--tl-quarter");
		const g4 = linesGradient(4);
		expect(g4.match(/linear-gradient/g)).toHaveLength(1);
		expect(g4.match(/--tl-quarter/g)).toHaveLength(2);
		expect(g4.match(/--tl-half/g)).toHaveLength(1);
		expect(g4.match(/--tl-hour/g)).toHaveLength(1); // 正時の線は 1 本だけ（二重に描かない）
	});
});
