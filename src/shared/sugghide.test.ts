import { describe, expect, test } from "bun:test";
import { defaultPrefs, hide, hideKey, isHidden, parsePrefs, prune, restore, serializePrefs, visibleSuggestions } from "./sugghide";

const a = { start: "10:00", end: "11:00", title: "261130 会議A" };
const b = { start: "13:00", end: "13:30", title: "261130 会議B" };
const D = "2026-11-30";

describe("提案の非表示", () => {
	test("キーは開始・終了・ノート名の組。日付ごとに覚える", () => {
		expect(hideKey(a)).toBe("10:00|11:00|261130 会議A");
		const p = hide(defaultPrefs(), D, a);
		expect(isHidden(p, D, a)).toBe(true);
		expect(isHidden(p, D, b)).toBe(false);
		expect(isHidden(p, "2026-12-01", a)).toBe(false);
	});
	test("同じ提案を二度非表示にしても増えない。元は変えない", () => {
		const p0 = defaultPrefs();
		const p1 = hide(p0, D, a);
		expect(hide(p1, D, a)).toBe(p1);
		expect(p0.hidden).toEqual({});
	});
	test("戻す: その日の分だけ消える", () => {
		let p = hide(hide(defaultPrefs(), D, a), "2026-11-29", b);
		p = restore(p, D);
		expect(isHidden(p, D, a)).toBe(false);
		expect(isHidden(p, "2026-11-29", b)).toBe(true);
		expect(restore(p, D)).toBe(p);
	});
	test("掃除: 14 日より前の日付の記録を捨てる（境界は残す）", () => {
		const p = { show: true, hidden: { "2026-11-15": ["x"], "2026-11-16": ["y"], "2026-11-30": ["z"] } };
		expect(Object.keys(prune(p, D).hidden)).toEqual(["2026-11-16", "2026-11-30"]);
		expect(prune({ show: true, hidden: { [D]: ["z"] } }, D).hidden[D]).toEqual(["z"]);
	});
	test("保存値の往復。壊れた値・不正な日付や型は既定・捨てる", () => {
		const p = hide(defaultPrefs(), D, a);
		expect(parsePrefs(serializePrefs(p))).toEqual(p);
		for (const raw of [null, "", "{", "[]", '{"show":1}']) expect(parsePrefs(raw)).toEqual(defaultPrefs());
		expect(parsePrefs('{"show":false,"hidden":{"bad":["x"],"2026-11-30":["k",3,"k"]}}')).toEqual({ show: false, hidden: { "2026-11-30": ["k"] } });
	});
	test("表示する提案と非表示の件数。show=false は全部出さない（件数は数える）", () => {
		const p = hide(defaultPrefs(), D, a);
		expect(visibleSuggestions([a, b], p, D)).toEqual({ shown: [b], hiddenCount: 1 });
		expect(visibleSuggestions([a, b], { ...p, show: false }, D)).toEqual({ shown: [], hiddenCount: 1 });
		expect(visibleSuggestions([], p, D)).toEqual({ shown: [], hiddenCount: 0 });
	});
});
