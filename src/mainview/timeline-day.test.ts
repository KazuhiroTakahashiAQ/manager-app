import { describe, expect, test } from "bun:test";
import { addDays, canNext, canPrev, earliestDay, hasPlanRange, isLiveDay, shiftDay } from "./timeline-day";

const today = "2026-11-28";

describe("日付移動", () => {
	test("月・年またぎ", () => {
		expect(addDays("2026-12-01", -1)).toBe("2026-11-30");
		expect(addDays("2026-01-01", -1)).toBe("2025-12-31");
	});
	test("最古は活動記録の最古。無ければ前日。未来・壊れた日付は無視", () => {
		expect(earliestDay(today, ["2026-11-20", "2026-11-16", "bad", "2026-12-30"])).toBe("2026-11-16");
		expect(earliestDay(today, [])).toBe("2026-11-27");
	});
	test("前日・翌日。今日より先と最古より前には動かない", () => {
		expect(shiftDay(today, -1, today, "2026-11-16")).toBe("2026-11-27");
		expect(shiftDay(today, 1, today, "2026-11-16")).toBe(today);
		expect(shiftDay("2026-11-16", -1, today, "2026-11-16")).toBe("2026-11-16");
		expect(shiftDay("2026-11-27", 1, today, "2026-11-16")).toBe(today);
	});
	test("ボタンの有効・無効", () => {
		expect(canNext(today, today)).toBe(false);
		expect(canNext("2026-11-27", today)).toBe(true);
		expect(canPrev("2026-11-16", "2026-11-16")).toBe(false);
		expect(canPrev(today, "2026-11-16")).toBe(true);
	});
});

describe("今日かどうか", () => {
	test("過去日は現在線・作業中表現を出さない", () => {
		expect(isLiveDay(today, today)).toBe(true);
		expect(isLiveDay("2026-11-27", today)).toBe(false);
	});
	test("予定が残る範囲は前日から", () => {
		expect(hasPlanRange("2026-11-27", today)).toBe(true);
		expect(hasPlanRange("2026-11-26", today)).toBe(false);
	});
});
