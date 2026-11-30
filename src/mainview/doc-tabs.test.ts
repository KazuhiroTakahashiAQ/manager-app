import { describe, expect, test } from "bun:test";
import { docLabel, dynamicDocTabs } from "./doc-tabs";
import { SHEET_TAB } from "./sheet-tab";

describe("doc-tabs", () => {
	test("docLabel", () => {
		expect(docLabel("tasks/設計.md")).toBe("設計");
	});
	test("dynamicDocTabs は固定タブと廃止したタブを除く", () => {
		const tabs = [{ path: "a.md" }, { path: SHEET_TAB }, { path: "app:now" }, { path: "app:readme" }, { path: "graph:ideas" }];
		expect(dynamicDocTabs(tabs).map((t) => t.path)).toEqual(["a.md", "graph:ideas"]);
	});
});

import { absDocPath, isMdTabPath } from "./doc-tabs";

describe("md タブのドラッグ", () => {
	test("md のノートのタブだけが対象（特別なタブ・md 以外は除く）", () => {
		expect(isMdTabPath("tasks/a.md")).toBe(true);
		expect(isMdTabPath("../DailyNote/2026-11-30.md")).toBe(true);
		expect(isMdTabPath("/Users/x/メモ.md")).toBe(true);
		expect(isMdTabPath("app:ideas")).toBe(false);
		expect(isMdTabPath("a.txt")).toBe(false);
	});
	test("相対パスを Manager/ 起点の絶対パスにする。.. と . を畳む。絶対パスはそのまま", () => {
		const m = "/Users/x/Vault/Manager";
		expect(absDocPath(m, "tasks/a.md")).toBe("/Users/x/Vault/Manager/tasks/a.md");
		expect(absDocPath(m, "../DailyNote/2026-11-30.md")).toBe("/Users/x/Vault/DailyNote/2026-11-30.md");
		expect(absDocPath(m, "./a/./b.md")).toBe("/Users/x/Vault/Manager/a/b.md");
		expect(absDocPath(m, "/Users/y/c.md")).toBe("/Users/y/c.md");
	});
});
