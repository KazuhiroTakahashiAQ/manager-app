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

import { existsSync, readFileSync } from "fs";
import { appendHeadingToNote } from "./notes";

describe("appendHeadingToNote（一時ディレクトリ）", () => {
	const read = (rel: string) => readFileSync(join(root, rel), "utf-8");
	test("見出しが無ければ末尾に追記し、rename で一時ファイルは残らない。2 回目は何もしない（二重追記なし）", () => {
		const r = appendHeadingToNote(root, "会議#雑感", "雑感");
		expect(r).toEqual({ status: "appended", path: "DailyNote/会議.md" });
		expect(read("DailyNote/会議.md")).toBe("# 日次の会議\n\n## 雑感\n");
		expect(existsSync(join(root, "DailyNote/会議.md.manager-tmp"))).toBe(false);
		expect(appendHeadingToNote(root, "会議", "雑感").status).toBe("exists");
		expect(read("DailyNote/会議.md")).toBe("# 日次の会議\n\n## 雑感\n");
	});
	test("続けて別の見出しを 3 つ。既存の本文は変わらず、順に増える", () => {
		for (const h of ["雑感", "残課題", "用語集"]) appendHeadingToNote(root, "会議", h);
		expect(read("DailyNote/会議.md")).toBe("# 日次の会議\n\n## 雑感\n\n## 残課題\n\n## 用語集\n");
	});
	test("既存の見出し（大文字小文字・空白の差）は何もしない。末尾改行なしのノートは補って追記", () => {
		expect(appendHeadingToNote(root, "Projects/会議", "議題 ").status).toBe("exists");
		writeFileSync(join(root, "Projects", "改行なし.md"), "本文");
		resetNoteIndex();
		expect(appendHeadingToNote(root, "改行なし", "新").status).toBe("appended");
		expect(read("Projects/改行なし.md")).toBe("本文\n\n## 新\n");
	});
	test("ノートが無ければ何もしない（作らない）", () => {
		expect(appendHeadingToNote(root, "無いノート", "見出し")).toEqual({ status: "no-note", path: "" });
		expect(listNotes(root)).toHaveLength(2);
	});
});
