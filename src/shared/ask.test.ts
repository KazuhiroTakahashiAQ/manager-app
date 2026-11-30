import { describe, expect, test } from "bun:test";
import { answerHandoff, askTermId, askToMessage, createdFromId, isStale, parseAsk } from "./ask";

const NOW = new Date("2026-12-01T10:00:00");
const ok = (v: unknown, file = "ask-20261201-090000.json") => parseAsk(v, file, NOW)!;

describe("parseAsk", () => {
	test("実例の形を読む。options はオブジェクトも文字列も。free は既定 true", () => {
		const a = ok({ question: "会場を決める", from: "tasks/A.md", options: [{ label: "オンライン", detail: "録画あり", recommended: true }, "会議室 A", { label: "" }], due: "2026-12-02" });
		expect(a.id).toBe("20261201-090000");
		expect(a.options).toEqual([{ label: "オンライン", detail: "録画あり", recommended: true }, { label: "会議室 A", detail: "", recommended: false }]);
		expect(a.free).toBe(true);
		expect(a.status).toBe("open");
		expect(a.created).toBe("2026-12-01T09:00:00"); // ファイル名から
		expect(ok({ question: "q", free: false }).free).toBe(false);
	});
	test("question が無い・壊れた形・ask 以外のファイル名は null", () => {
		expect(parseAsk({ question: " " }, "ask-1.json", NOW)).toBeNull();
		expect(parseAsk([], "ask-1.json", NOW)).toBeNull();
		expect(parseAsk(null, "ask-1.json", NOW)).toBeNull();
		expect(parseAsk({ question: "q" }, "handoff-1.json", NOW)).toBeNull();
	});
	test("status・inferred の読み。不正な status は open。選択肢は 8 件まで", () => {
		expect(ok({ question: "q", status: "answered", answer: "x", inferred: true })).toMatchObject({ status: "answered", answer: "x", inferred: true });
		expect(ok({ question: "q", status: "???" }).status).toBe("open");
		expect(ok({ question: "q", options: Array.from({ length: 12 }, (_, i) => `o${i}`) }).options).toHaveLength(8);
	});
	test("createdFromId", () => {
		expect(createdFromId("20261201-090507-x")).toBe("2026-12-01T09:05:07");
		expect(createdFromId("zzz")).toBeNull();
	});
});

describe("宛先と回答", () => {
	test("from → タブの id（handoff の宛先と同じ形式）", () => {
		expect(askTermId("main")).toBe("main");
		expect(askTermId("system")).toBe("system");
		expect(askTermId("self")).toBe("self");
		expect(askTermId("tasks/ダイダン.md")).toBe("task:tasks/ダイダン.md");
		expect(askTermId("")).toBeNull();
		expect(askTermId("tasks/a/b.md")).toBeNull();
	});
	test("回答の handoff は [人の回答] で始まり、質問と回答を 1 つの発言にする。質問は 140 字で切る", () => {
		const h = answerHandoff(ok({ question: "会場を\n決める", from: "tasks/A.md" }), " オンライン ");
		expect(h).toEqual({ to: "tasks/A.md", from: "人", brief: "[人の回答] 質問: 会場を 決める\n回答: オンライン" });
		expect(answerHandoff(ok({ question: "あ".repeat(300), from: "main" }), "x").brief.split("\n")[0]!.length).toBeLessThan(160);
	});
});

describe("期限切れ・日付またぎ → messages", () => {
	const mk = (created: string, extra: object = {}) => ok({ question: "q", from: "main", created, ...extra });
	test("同じ日で 12 時間以内なら open のまま。日付がまたぐ・12 時間超・期限超過で stale", () => {
		expect(isStale(mk("2026-12-01T09:00:00"), NOW)).toBe(false);
		expect(isStale(mk("2026-11-30T23:30:00"), NOW)).toBe(true);
		expect(isStale(mk("2026-12-01T09:00:00"), new Date("2026-12-01T21:30:00"))).toBe(true);
		expect(isStale(mk("2026-12-01T09:30:00", { due: "2026-12-01T09:45:00" }), NOW)).toBe(true);
		expect(isStale(mk("2026-12-01T09:30:00", { due: "2026-12-01" }), NOW)).toBe(false);
	});
	test("open 以外・日時が読めないものは stale にしない", () => {
		expect(isStale(mk("2026-11-30T00:00:00", { status: "answered" }), NOW)).toBe(false);
		expect(isStale(mk("bad"), NOW)).toBe(false);
	});
	test("messages のノート: kind=確認・status=未読・from・options（JSON 配列）・要件に質問・選択肢の説明", () => {
		const m = askToMessage(ok({ question: "会場を決める", from: "tasks/A.md", task: "[[A]]", options: [{ label: "オンライン", detail: "録画あり", recommended: true }, "会議室 A"] }), NOW);
		expect(m.name).toBe("2026-12-01-1000-ask-会場を決める.md");
		expect(m.content).toContain("kind: 確認");
		expect(m.content).toContain("status: 未読");
		expect(m.content).toContain("from: tasks/A.md");
		expect(m.content).toContain('options: ["オンライン","会議室 A"]');
		expect(m.content).toContain("## 要件\n会場を決める");
		expect(m.content).toContain("- オンライン: 録画あり（推奨）");
		expect(m.content.startsWith("---\n")).toBe(true);
	});
});
