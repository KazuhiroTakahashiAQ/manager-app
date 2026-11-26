import { describe, expect, test } from "bun:test";
import { DEFAULT_FILTER, filterRows, ideaGraph, ideaRows, ideaSections, parseFilter, parseSort, sortRows, taskRef } from "./ideas-view";

const idea = (name: string, fm: Record<string, string>) => ({ path: `ideas/${name}.md`, name, fm });
const ideas = [
	idea("20261110-a", { title: "A", status: "新規", route: "タスク", task: "[[2026-11-01-0900-t1]]", source: "mgr", created: "2026-11-10T09:00" }),
	idea("20261111-b", { status: "温め中", route: "目標", goal: "売上", created: "2026-11-11T09:00" }),
	idea("20261112-c", { title: "C", status: "見送り", route: "単独", created: "2026-11-12T09:00" }),
	idea("20261113-d", { title: "D", status: "新規", route: "単独", project: "PJ1", created: "2026-11-13T09:00" }),
];
const tasks = [{ path: "tasks/2026-11-01-0900-t1.md", name: "2026-11-01-0900-t1", fm: { status: "doing" } }];

describe("taskRef", () => {
	test("リンク・拡張子・別名を正規化", () => {
		expect(taskRef("[[x]]")).toBe("tasks/x.md");
		expect(taskRef("tasks/x.md")).toBe("tasks/x.md");
		expect(taskRef("[[x|別名]]")).toBe("tasks/x.md");
		expect(taskRef("")).toBe("");
	});
});

describe("ideaRows / filter / sort", () => {
	const rows = ideaRows(ideas);
	test("表の列", () => {
		expect(rows[0]).toMatchObject({ title: "A", status: "新規", route: "タスク", target: "t1", source: "mgr", created: "2026-11-10" });
		expect(rows[1]).toMatchObject({ title: "b", route: "目標", target: "売上", status: "温め中" });
		expect(rows[3]!.target).toBe("PJ1");
	});
	test("既定は新規・温め中だけ", () => {
		expect(filterRows(rows, DEFAULT_FILTER).map((r) => r.title)).toEqual(["A", "b", "D"]);
		expect(filterRows(rows, { status: "all", route: "" })).toHaveLength(4);
		expect(filterRows(rows, { status: "見送り", route: "" }).map((r) => r.title)).toEqual(["C"]);
		expect(filterRows(rows, { status: "all", route: "単独" }).map((r) => r.title)).toEqual(["C", "D"]);
	});
	test("並べ替え", () => {
		expect(sortRows(rows, "created", -1).map((r) => r.title)).toEqual(["D", "C", "b", "A"]);
		expect(sortRows(rows, "title", 1).map((r) => r.title)).toEqual(["A", "b", "C", "D"]);
		const before = rows.map((r) => r.title);
		sortRows(rows, "status", 1);
		expect(rows.map((r) => r.title)).toEqual(before);
	});
	test("保存値の読み出し。壊れた値は既定", () => {
		expect(parseFilter("xx", "yy")).toEqual(DEFAULT_FILTER);
		expect(parseFilter("all", "目標")).toEqual({ status: "all", route: "目標" });
		expect(parseSort(null)).toEqual({ key: "created", dir: -1 });
		expect(parseSort("title:1")).toEqual({ key: "title", dir: 1 });
		expect(parseSort("zzz:1").key).toBe("created");
	});
});

describe("ideaGraph", () => {
	test("紐づけ先のノードとエッジ。単独は下段の孤立", () => {
		const g = ideaGraph(ideas, tasks);
		const ids = g.nodes.map((n) => n.id);
		expect(ids).toContain("task:tasks/2026-11-01-0900-t1.md");
		expect(ids).toContain("goal:売上");
		expect(ids).toContain("pj:PJ1");
		expect(g.edges).toContainEqual({ a: "idea:ideas/20261110-a.md", b: "task:tasks/2026-11-01-0900-t1.md" });
		const c = g.nodes.find((n) => n.id === "idea:ideas/20261112-c.md")!;
		const a = g.nodes.find((n) => n.id === "idea:ideas/20261110-a.md")!;
		expect(g.edges.some((e) => e.a === c.id)).toBe(false);
		expect(c.y!).toBeGreaterThan(a.y!);
		expect(g.nodes.find((n) => n.id.startsWith("task:"))!.status).toBe("doing");
	});
	test("0 件", () => {
		expect(ideaGraph([], [])).toMatchObject({ nodes: [], edges: [], fixed: true });
	});
	test("全ノードに座標がある・id は重複しない", () => {
		const g = ideaGraph(ideas, tasks);
		expect(g.nodes.every((n) => typeof n.x === "number" && typeof n.y === "number")).toBe(true);
		expect(new Set(g.nodes.map((n) => n.id)).size).toBe(g.nodes.length);
	});
});

describe("ideaSections", () => {
	test("内容・補完・次の一手だけ取る", () => {
		const s = ideaSections("## 内容\nあ\n\n## 補完\nい\n## その他\nう\n## 次の一手\nえ");
		expect(s).toEqual([
			{ heading: "内容", text: "あ" },
			{ heading: "補完", text: "い" },
			{ heading: "次の一手", text: "え" },
		]);
		expect(ideaSections("")).toEqual([]);
	});
});
