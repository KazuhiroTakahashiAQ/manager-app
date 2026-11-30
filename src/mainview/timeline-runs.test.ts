import { describe, expect, test } from "bun:test";
import { buildRunBars, defaultVis, parseVis, runColor, RUN_CATS, serializeVis, visibleAgents, visibleBars } from "./timeline-runs";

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
		expect(parseVis(serializeVis({ show: false, hidden: ["off"], agents: true }))).toEqual({ show: false, hidden: ["off"], agents: true });
		expect(parseVis('{"show":true,"hidden":["off","off","zzz",3]}')).toEqual({ show: true, hidden: ["off"], agents: false });
	});
	test("旧い保存値（agents なし）は移行：エージェント稼働は非表示、hidden の worker は捨てる。show は活動記録の表示として引き継ぐ", () => {
		expect(parseVis('{"show":false,"hidden":["worker","idle"]}')).toEqual({ show: false, hidden: ["idle"], agents: false });
		expect(parseVis('{"show":true,"hidden":[]}')).toEqual({ show: true, hidden: [], agents: false });
		expect(defaultVis().agents).toBe(false);
	});
	test("活動記録の列に worker は入らない。エージェント稼働は agents のときだけ、別に lane を詰める", () => {
		const w = { id: "1", type: "system-engineer", description: "d", state: "done", startedAt: at(9), endedAt: at(10) };
		const bars = buildRunBars([act("09:00", "10:00", "task"), act("09:30", "10:30", "off")], [w], day, at(12), labels);
		expect(visibleBars(bars, defaultVis()).map((b) => b.cat)).toEqual(["task", "off"]);
		expect(visibleAgents(bars, defaultVis())).toEqual([]);
		const ag = visibleAgents(bars, { ...defaultVis(), agents: true });
		expect(ag.map((b) => [b.cat, b.lane, b.text])).toEqual([["worker", 0, "system-engineer 1h"]]);
		expect(visibleBars(bars, { show: true, hidden: ["task"], agents: true }).map((b) => [b.cat, b.lane])).toEqual([["off", 0]]);
		expect(visibleBars(bars, { show: false, hidden: [], agents: true })).toEqual([]);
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

import { fmtDur, longestItem, mergeSpans, popRows, POP_ROWS_MAX } from "./timeline-runs";

describe("活動のまとめ", () => {
	const A = (from: string, to: string, label: string, summary = "") => ({ from, to, label, task: "", app: "App", summary });
	test("同じカテゴリの連続・隙間 5 分以内はまとめる。6 分以上は分ける", () => {
		const bars = buildRunBars([A("09:00", "09:30", "related"), A("09:30", "10:00", "related"), A("10:05", "10:20", "related"), A("10:26", "10:40", "related")], [], day, at(12), labels);
		expect(bars.map((b) => [b.a, b.b, b.items.length])).toEqual([[540, 620, 3], [626, 641, 1]]);
	});
	test("別カテゴリが挟まればまとめない", () => {
		const bars = buildRunBars([A("09:00", "09:30", "task"), A("09:30", "09:40", "off"), A("09:40", "10:00", "task")], [], day, at(12), labels);
		expect(bars.map((b) => [b.cat, b.items.length])).toEqual([["task", 1], ["off", 1], ["task", 1]]);
	});
	test("まとめたバーは開始＝最初・終了＝最後。ラベルは「カテゴリ 合計時間」、タイトルに区間数", () => {
		const [b] = buildRunBars([A("09:00", "09:30", "related", "a"), A("09:30", "10:20", "related", "長い")], [], day, at(12), labels);
		expect([b!.a, b!.b, b!.text]).toEqual([540, 620, "関連の仕事 1h20m"]);
		expect(b!.title).toContain("09:00-10:20");
		expect(b!.title).toContain("2 区間");
		expect(b!.summary).toBe("長い"); // 代表は最長の区間
	});
	test("1 区間だけのバーは従来どおり（要約をラベルに）", () => {
		const [b] = buildRunBars([A("09:00", "09:30", "task", "要約")], [], day, at(12), labels);
		expect([b!.text, b!.items.length]).toEqual(["App · 要約", 1]);
	});
	test("日末（24:00）までの区間も扱える。worker はまとめない", () => {
		const w = (id: string, s: number) => ({ id, type: "x", description: "", state: "done", startedAt: at(10, s), endedAt: at(10, s + 5) });
		const bars = buildRunBars([A("23:30", "24:00", "idle")], [w("1", 0), w("2", 6)], day, at(12), labels);
		expect(bars.filter((b) => b.cat === "worker")).toHaveLength(2);
		expect(bars.find((b) => b.cat === "idle")!.b).toBe(1440);
	});
	test("mergeSpans は入力の順序に依らない。lane はまとめた後のバーで決まる", () => {
		const raw = (a: number, b: number) => ({ cat: "task" as const, from: "", to: "", a, b, task: "", app: "", summary: "" });
		expect(mergeSpans([raw(60, 70), raw(0, 10), raw(10, 20)])).toHaveLength(2);
		const bars = buildRunBars([A("09:00", "09:30", "task"), A("09:30", "10:00", "task"), A("09:45", "10:30", "related")], [], day, at(12), labels);
		expect(bars.map((b) => b.lane)).toEqual([0, 1]);
	});
	test("ポップアップの区間は上限まで。あふれは件数", () => {
		const items = Array.from({ length: 20 }, (_, i) => ({ from: "", to: "", a: i, b: i + 1, task: "", app: "", summary: "" }));
		expect(popRows(items)).toMatchObject({ more: 20 - POP_ROWS_MAX });
		expect(popRows(items).rows).toHaveLength(POP_ROWS_MAX);
		expect(popRows(items.slice(0, 3)).more).toBe(0);
	});
	test("longestItem と fmtDur", () => {
		const it = (a: number, b: number) => ({ from: "", to: "", a, b, task: "", app: "", summary: String(a) });
		expect(longestItem([it(0, 10), it(10, 40), it(40, 70)]).summary).toBe("10");
		expect([fmtDur(80), fmtDur(45), fmtDur(120), fmtDur(0)]).toEqual(["1h20m", "45m", "2h", "0m"]);
	});
});

describe("元データが重ならなければ、バーも重ならない（実データの形）", () => {
	// state/activity/2026-11-27.jsonl の先頭と同じ形：5 分・10 分の短い区間が連続する
	const rows: [string, string, string][] = [
		["09:00", "09:05", "related"],
		["09:05", "09:15", "related"],
		["09:15", "09:20", "task"],
		["09:20", "09:25", "off"],
		["09:25", "09:35", "related"],
		["09:35", "09:40", "related"],
		["09:40", "09:45", "idle"],
		["09:45", "09:50", "related"],
	];
	const acts = rows.map(([from, to, label]) => ({ from, to, label, task: "", app: "App", summary: "s" }));
	test("5 分の区間を 15 分に伸ばしても次のバーと時間で交差しない。lane は 1 本のまま", () => {
		const bars = buildRunBars(acts, [], day, at(12), labels);
		for (let i = 0; i < bars.length; i++) for (let j = i + 1; j < bars.length; j++) expect(bars[i]!.a < bars[j]!.b && bars[j]!.a < bars[i]!.b).toBe(false);
		expect(new Set(bars.map((b) => b.lane))).toEqual(new Set([0]));
		// 09:15-09:20 の task は 15 分に伸ばさず、次の off の開始（09:20）で止まる
		expect(bars.find((b) => b.cat === "task")).toMatchObject({ a: 555, b: 560 });
	});
	test("まとめるときの隙間は元の区間の終わりで数える（伸ばした終わりではない）", () => {
		const bars = buildRunBars([act("09:00", "09:03", "task"), act("09:10", "09:20", "task")], [], day, at(12), labels);
		expect(bars).toHaveLength(2); // 隙間 7 分 > 5 分。伸ばした終わり(09:15)で数えるとまとまってしまう
	});
	test("元データ自体が重なっているときだけ lane で横に分ける", () => {
		const bars = buildRunBars([act("09:00", "09:30", "task"), act("09:20", "09:40", "off")], [], day, at(12), labels);
		expect(bars.map((b) => b.lane)).toEqual([0, 1]);
	});
});
