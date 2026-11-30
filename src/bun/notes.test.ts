import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { listNotes, noteHeadings, resetNoteIndex } from "./notes";

let root = "";
beforeEach(() => {
	resetNoteIndex();
	root = mkdtempSync(join(tmpdir(), "notes-"));
	for (const d of ["Projects", "DailyNote", ".obsidian", "node_modules/x"]) mkdirSync(join(root, d), { recursive: true });
	writeFileSync(join(root, "Projects", "会議.md"), "# 議題\n## 決定\n");
	writeFileSync(join(root, "DailyNote", "会議.md"), "# 日次の会議\n");
	writeFileSync(join(root, ".obsidian", "hidden.md"), "# h\n");
	writeFileSync(join(root, "node_modules/x/readme.md"), "# r\n");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("noteHeadings", () => {
	test("一覧は隠しディレクトリ・node_modules を除く", () => expect(listNotes(root).sort()).toEqual(["DailyNote/会議.md", "Projects/会議.md"]));
	test("同名が複数なら DailyNote に近い方の見出し。| と # は無視", () => {
		expect(noteHeadings(root, "会議#議題|別名")).toEqual({ found: true, path: "DailyNote/会議.md", headings: ["日次の会議"] });
	});
	test("見つからなければ found:false（候補なし）。何も作らない", () => {
		expect(noteHeadings(root, "無いノート")).toEqual({ found: false, path: "", headings: [] });
		expect(listNotes(root).length).toBe(2);
	});
});
