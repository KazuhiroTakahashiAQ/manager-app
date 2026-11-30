import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { answerAsk, listAsks, sweepAsks } from "./ask";

let cwd = "";
const NOW = new Date("2026-12-01T10:00:00");
const ui = () => join(cwd, "state", "ui");
const put = (name: string, v: unknown) => writeFileSync(join(ui(), name), typeof v === "string" ? v : JSON.stringify(v));
beforeEach(() => {
	cwd = mkdtempSync(join(tmpdir(), "ask-"));
	mkdirSync(ui(), { recursive: true });
});
afterEach(() => rmSync(cwd, { recursive: true, force: true }));

describe("listAsks / answerAsk", () => {
	test("一覧は作成順。書きかけ・壊れたファイル・question 無しは飛ばす", () => {
		put("ask-20261201-090000.json", { question: "b", from: "main" });
		put("ask-20261201-080000.json", { question: "a", from: "main" });
		put("ask-20261201-070000.json", "{書きかけ");
		put("ask-20261201-060000.json", { title: "x" });
		expect(listAsks(cwd, NOW).map((a) => a.question)).toEqual(["a", "b"]);
	});
	test("回答すると handoff が書かれ（宛先 = from、[人の回答]）、ask は answered になる", () => {
		put("ask-20261201-090000.json", { question: "会場を決める", from: "tasks/A.md", options: ["オンライン"] });
		expect(answerAsk(cwd, "20261201-090000", "オンライン", NOW)).toEqual({ ok: true });
		const h = readdirSync(ui()).filter((f) => f.startsWith("handoff-"));
		expect(h).toHaveLength(1);
		const body = JSON.parse(readFileSync(join(ui(), h[0]!), "utf-8"));
		expect(body).toMatchObject({ to: "tasks/A.md", from: "人" });
		expect(body.brief).toBe("[人の回答] 質問: 会場を決める\n回答: オンライン");
		const a = JSON.parse(readFileSync(join(ui(), "ask-20261201-090000.json"), "utf-8"));
		expect(a).toMatchObject({ status: "answered", answer: "オンライン", question: "会場を決める" });
	});
	test("二重回答・宛先不明・空の回答・存在しない問いは何も書かない", () => {
		put("ask-20261201-090000.json", { question: "q", from: "main" });
		put("ask-20261201-090100.json", { question: "q", from: "????" });
		expect(answerAsk(cwd, "20261201-090000", "  ", NOW).ok).toBe(false);
		expect(answerAsk(cwd, "20261201-090100", "x", NOW).ok).toBe(false);
		expect(answerAsk(cwd, "zzz", "x", NOW).ok).toBe(false);
		expect(answerAsk(cwd, "20261201-090000", "x", NOW).ok).toBe(true);
		expect(answerAsk(cwd, "20261201-090000", "y", NOW).ok).toBe(false);
		expect(readdirSync(ui()).filter((f) => f.startsWith("handoff-"))).toHaveLength(1);
	});
	test("同じ秒に 2 件回答しても handoff の名前が重ならない", () => {
		put("ask-20261201-090000.json", { question: "a", from: "main" });
		put("ask-20261201-090001.json", { question: "b", from: "system" });
		answerAsk(cwd, "20261201-090000", "x", NOW);
		answerAsk(cwd, "20261201-090001", "y", NOW);
		expect(readdirSync(ui()).filter((f) => f.startsWith("handoff-"))).toHaveLength(2);
	});
});

describe("sweepAsks", () => {
	test("日付またぎの open は messages に移し、ask は moved（移動先を記録）。今日の open は触らない", () => {
		put("ask-20261130-230000.json", { question: "昨日の問い", from: "main", options: ["A", "B"] });
		put("ask-20261201-090000.json", { question: "今日の問い", from: "main" });
		expect(sweepAsks(cwd, NOW)).toBe(true);
		const msgs = readdirSync(join(cwd, "messages"));
		expect(msgs).toHaveLength(1);
		expect(readFileSync(join(cwd, "messages", msgs[0]!), "utf-8")).toContain("昨日の問い");
		const moved = JSON.parse(readFileSync(join(ui(), "ask-20261130-230000.json"), "utf-8"));
		expect(moved).toMatchObject({ status: "moved", moved_to: `messages/${msgs[0]}` });
		expect(JSON.parse(readFileSync(join(ui(), "ask-20261201-090000.json"), "utf-8")).status).toBeUndefined();
		expect(sweepAsks(cwd, NOW)).toBe(false); // 二重に移さない
	});
	test("答え済み・移動済みの記録は 3 日で消す。同名のノートがあれば連番", () => {
		put("ask-20261125-090000.json", { question: "古い", from: "main", status: "answered" });
		const old = new Date(NOW.getTime() - 4 * 86_400_000);
		utimesSync(join(ui(), "ask-20261125-090000.json"), old, old);
		sweepAsks(cwd, NOW);
		expect(existsSync(join(ui(), "ask-20261125-090000.json"))).toBe(false);
		put("ask-20261130-220000.json", { question: "同じ", from: "main" });
		put("ask-20261130-230000.json", { question: "同じ", from: "main" });
		sweepAsks(cwd, NOW);
		expect(readdirSync(join(cwd, "messages"))).toHaveLength(2);
	});
});
