import { describe, expect, test } from "bun:test";
import { buildRunBars, defaultVis, parseVis, runColor, RUN_CATS, serializeVis, visibleBars } from "./timeline-runs";

const day = new Date(2026, 10, 27, 0, 0, 0);
const at = (h: number, m = 0) => day.getTime() + (h * 60 + m) * 60000;
const labels = { task: "タスク", related: "関連の仕事", off: "関係ないこと", idle: "離席" };
const act = (from: string, to: string, label: string) => ({ from, to, label, task: "t", app: "", summary: "" });

describe("buildRunBars", () => {
	test("活動は from-to のバー。短い区間は 15 分に伸ばす。不正な行・未知の label は捨てる", () => {
		const bars = buildRunBars([act("09:00", "10:30", "task"), act("11:00", "11:05", "off"), act("x", "10:00", "task"), act("12:00", "13:00", "zzz")], [], day, at(12), labels);
		expect(bars.map((b) => [b.cat, b.a, b.b])).toEqual([["task", 540, 630], ["off", 660, 675]]);
	});
	test("worker は開始〜終了。作業中は now まで伸びて live", () => {
		const w = { id: "1", type: "builder", description: "d", state: "running", startedAt: at(10), endedAt: 0 };
		const [b] = buildRunBars([], [w], day, at(11, 30), labels);
		expect([b!.cat, b!.a, b!.b, b!.live]).toEqual(["worker", 600, 690, true]);
		const [d] = buildRunBars([], [{ ...w, state: "done", endedAt: at(10, 40) }], day, at(11), labels);
		expect([d!.b, d!.live]).toEqual([640, false]);
	});
	test("その日にかからない worker は載せない。前日から続くものは 0:00 から", () => {
		const old = { id: "o", type: "x", description: "", state: "done", startedAt: at(-30), endedAt: at(-29) };
		const carry = { id: "c", type: "x", description: "", state: "running", startedAt: at(-2), endedAt: 0 };
		expect(buildRunBars([], [old], day, at(1), labels)).toEqual([]);
		expect(buildRunBars([], [carry], day, at(1), labels)[0]!.a).toBe(0);
	});
	test("重なりは lane を分ける", () => {
		const bars = buildRunBars([act("09:00", "10:00", "task"), act("09:30", "10:30", "related"), act("10:00", "11:00", "task")], [], day, at(12), labels);
		expect(bars.map((b) => b.lane)).toEqual([0, 1, 0]);
	});
});

describe("色", () => {
	test("カテゴリごとに色相が違い、離席以外は L・C が同じ", () => {
		const hues = RUN_CATS.map((c) => c.hue);
		expect(new Set(hues).size).toBe(RUN_CATS.length);
		expect(runColor("task")).toMatch(/^oklch\(0\.74 0\.12 154\)$/);
		expect(runColor("idle")).toContain("0.02");
	});
});

describe("表示の設定", () => {
	test("壊れた値・形違いは既定（全部表示）", () => {
		for (const raw of [null, "", "{", "null", "[]", '{"show":1,"hidden":[]}', '{"show":true}']) expect(parseVis(raw)).toEqual(defaultVis());
	});
	test("往復できる。未知のカテゴリ・重複は捨てる", () => {
		expect(parseVis(serializeVis({ show: false, hidden: ["off"] }))).toEqual({ show: false, hidden: ["off"] });
		expect(parseVis('{"show":true,"hidden":["off","off","zzz",3]}')).toEqual({ show: true, hidden: ["off"] });
	});
	test("隠したカテゴリを除き lane を詰め直す。show=false なら空", () => {
		const bars = buildRunBars([act("09:00", "10:00", "task"), act("09:30", "10:30", "off")], [], day, at(12), labels);
		expect(bars.map((b) => b.lane)).toEqual([0, 1]);
		expect(visibleBars(bars, { show: true, hidden: ["task"] }).map((b) => [b.cat, b.lane])).toEqual([["off", 0]]);
		expect(visibleBars(bars, { show: false, hidden: [] })).toEqual([]);
	});
});

describe("過去日", () => {
	test("過去日表示では作業中でも live にしない（日の終わりで切る）", () => {
		const w = { id: "1", type: "x", description: "", state: "running", startedAt: at(10), endedAt: 0 };
		expect(buildRunBars([], [w], day, at(11), labels, true)[0]!.live).toBe(true);
		const [b] = buildRunBars([], [w], day, at(30), labels, false);
		expect([b!.live, b!.b]).toEqual([false, 1440]);
	});
	test("データ無し（活動も worker も無い）は空", () => expect(buildRunBars([], [], day, at(12), labels, false)).toEqual([]));
});
