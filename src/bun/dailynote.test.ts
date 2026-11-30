import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { dailyNotePath, editTimeBlock, readTimeBlocks } from "./dailynote";

let root = "";
let manager = "";
const TODAY = "2026-11-30";
const note = "---\nmindmap-plugin: basic\n---\n\n## Goal\n- メモ\n\n## ToDo\n\n## Memo\n";
beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "dn-"));
	manager = join(root, "Manager");
	mkdirSync(manager);
	mkdirSync(join(root, "DailyNote"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("editTimeBlock（一時ディレクトリ）", () => {
	test("DailyNote は Manager の兄弟の DailyNote/日付.md", () => expect(dailyNotePath(manager, TODAY)).toBe(join(root, "DailyNote", `${TODAY}.md`)));
	test("追加→時間変更→タイトル変更→削除。ほかの行は変わらない", () => {
		const p = dailyNotePath(manager, TODAY);
		writeFileSync(p, note);
		let r = editTimeBlock(manager, { date: TODAY, op: "add", to: { start: "13:15", end: "13:35", title: "ここ" } }, TODAY);
		expect(r.ok).toBe(true);
		expect(readFileSync(p, "utf-8")).toBe(note.replace("- メモ\n", "- メモ\n- [ ] 13:15 - 13:35 [[ここ]]\n"));
		r = editTimeBlock(manager, { date: TODAY, op: "update", key: { start: "13:15", end: "13:35", title: "ここ" }, to: { start: "13:30", end: "14:00", title: "ここ" } }, TODAY);
		expect(r.blocks).toEqual([{ start: "13:30", end: "14:00", title: "ここ", done: false }]);
		r = editTimeBlock(manager, { date: TODAY, op: "update", key: { start: "13:30", end: "14:00", title: "ここ" }, to: { start: "13:30", end: "14:00", title: "新名" } }, TODAY);
		expect(readFileSync(p, "utf-8")).toContain("[[新名]]");
		r = editTimeBlock(manager, { date: TODAY, op: "remove", key: { start: "13:30", end: "14:00", title: "新名" } }, TODAY);
		expect(r.ok).toBe(true);
		expect(readFileSync(p, "utf-8")).toBe(note);
		expect(existsSync(`${p}.manager-tmp`)).toBe(false);
	});
	test("外で編集されて行が無ければ何も書かず理由を返す", () => {
		const p = dailyNotePath(manager, TODAY);
		writeFileSync(p, note);
		const r = editTimeBlock(manager, { date: TODAY, op: "remove", key: { start: "13:15", end: "13:35", title: "無い" } }, TODAY);
		expect(r).toMatchObject({ ok: false });
		expect(readFileSync(p, "utf-8")).toBe(note);
	});
	test("過去日は書かない。DailyNote が無い今日は人の見出し構成で作る", () => {
		const p = dailyNotePath(manager, "2026-11-29");
		writeFileSync(p, note);
		expect(editTimeBlock(manager, { date: "2026-11-29", op: "add", to: { start: "09:00", end: "09:15", title: "a" } }, TODAY).ok).toBe(false);
		expect(readFileSync(p, "utf-8")).toBe(note);
		const r = editTimeBlock(manager, { date: TODAY, op: "add", to: { start: "09:00", end: "09:15", title: "a" } }, TODAY);
		expect(r.ok).toBe(true);
		expect(readFileSync(dailyNotePath(manager, TODAY), "utf-8")).toStartWith("## Goal\n- [ ] 09:00 - 09:15 [[a]]");
	});
	test("不正な日付・要求は書かない。読み取りは存在しない日で空", () => {
		expect(editTimeBlock(manager, { date: "../x", op: "add", to: { start: "09:00", end: "09:15", title: "a" } }, TODAY).ok).toBe(false);
		expect(editTimeBlock(manager, { date: TODAY, op: "update" }, TODAY).ok).toBe(false);
		expect(readTimeBlocks(manager, TODAY)).toEqual({ blocks: [], exists: false, hasGoal: false });
	});
});

describe("見出しの自動追記（DailyNote の保存と連動）", () => {
	const add = (title: string) => editTimeBlock(manager, { date: TODAY, op: "add", to: { start: "09:00", end: "09:15", title } }, TODAY);
	test("見出し付きで確定するとノート末尾に追記して通知。同じ見出しを続けても二重に追記しない", () => {
		writeFileSync(dailyNotePath(manager, TODAY), note);
		writeFileSync(join(root, "ドキュメント整理.md"), "# 概要\n");
		const r = add("ドキュメント整理#雑感");
		expect(r.ok).toBe(true);
		expect(r.notice).toContain("## 雑感");
		expect(readFileSync(join(root, "ドキュメント整理.md"), "utf-8")).toBe("# 概要\n\n## 雑感\n");
		expect(add("ドキュメント整理#雑感").notice).toBeUndefined();
		expect(readFileSync(join(root, "ドキュメント整理.md"), "utf-8")).toBe("# 概要\n\n## 雑感\n");
	});
	test("ノートが無ければ作らない。DailyNote の行は保存される。見出しなしは何もしない", () => {
		writeFileSync(dailyNotePath(manager, TODAY), note);
		const r = add("存在しないノート#見出し");
		expect(r.ok).toBe(true);
		expect(r.notice).toBeUndefined();
		expect(existsSync(join(root, "存在しないノート.md"))).toBe(false);
		expect(readFileSync(dailyNotePath(manager, TODAY), "utf-8")).toContain("[[存在しないノート#見出し]]");
		writeFileSync(join(root, "a.md"), "x\n");
		expect(add("a").notice).toBeUndefined();
		expect(readFileSync(join(root, "a.md"), "utf-8")).toBe("x\n");
	});
	test("更新: タイトルが変わったときだけ追記し、時間だけの変更では触らない", () => {
		writeFileSync(dailyNotePath(manager, TODAY), note);
		writeFileSync(join(root, "n.md"), "x\n");
		add("n");
		const key = { start: "09:00", end: "09:15", title: "n" };
		const t = editTimeBlock(manager, { date: TODAY, op: "update", key, to: { start: "09:15", end: "09:30", title: "n" } }, TODAY);
		expect(t.notice).toBeUndefined();
		const u = editTimeBlock(manager, { date: TODAY, op: "update", key: { ...key, start: "09:15", end: "09:30" }, to: { start: "09:15", end: "09:30", title: "n#新" } }, TODAY);
		expect(u.notice).toContain("## 新");
		expect(readFileSync(join(root, "n.md"), "utf-8")).toBe("x\n\n## 新\n");
	});
});
