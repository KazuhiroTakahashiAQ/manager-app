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
