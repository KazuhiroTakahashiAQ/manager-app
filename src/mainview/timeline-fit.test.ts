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

import { afterLabel, beforeLabel, hoursFromScroll, outsideCounts, scrollTopFor, VIEW_HOURS } from "./timeline-fit";

describe("表示範囲 6:00〜21:00", () => {
	test("基準は 15 時間", () => expect(VIEW_HOURS).toBe(15));
	test("範囲外の件数。範囲をまたぐ項目は両方、範囲内だけなら 0", () => {
		expect(outsideCounts([{ a: 540, b: 600 }])).toEqual({ before: 0, after: 0 });
		expect(outsideCounts([{ a: 300, b: 400 }, { a: 1200, b: 1300 }, { a: 0, b: 1440 }])).toEqual({ before: 2, after: 2 });
		expect(outsideCounts([{ a: 360, b: 1260 }])).toEqual({ before: 0, after: 0 });
		expect(outsideCounts([])).toEqual({ before: 0, after: 0 });
	});
	test("スクロール位置は時刻で持ち、縮尺が変わっても保てる", () => {
		expect(scrollTopFor(6, 30)).toBe(180);
		expect(hoursFromScroll(180, 30)).toBe(6);
		expect(scrollTopFor(hoursFromScroll(180, 30), 20)).toBe(120);
		expect(hoursFromScroll(100, 0)).toBe(6);
		expect(scrollTopFor(-3, 30)).toBe(0);
	});
	test("目印の文言", () => {
		expect(beforeLabel(3)).toBe("6:00 より前に 3 件");
		expect(afterLabel(2)).toBe("21:00 以降に 2 件");
	});
});
