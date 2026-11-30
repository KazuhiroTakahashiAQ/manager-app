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
