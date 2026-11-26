// 「アイデア」タブの表・グラフ・詳細の材料（DOM に触れない純関数。単体テストできる形）。

import type { GraphEdge, GraphNode } from "./graph";

export type IdeaLike = { path: string; name: string; fm: Record<string, string | undefined>; summary?: string; mtime?: number };
export type TaskLike = { path: string; name: string; fm: Record<string, string | undefined> };

export const IDEAS_TAB = "graph:ideas";
export const IDEAS_LABEL = "アイデア";

export const STATUSES = ["新規", "温め中", "タスク化", "見送り"] as const;
export const ROUTES = ["タスク", "目標", "単独"] as const;
export type Route = (typeof ROUTES)[number];
/** 状態の絞り込み。open = 新規・温め中（実行は後回しの、まだ生きているもの） */
export type StatusFilter = "open" | "all" | (typeof STATUSES)[number];
export type Filter = { status: StatusFilter; route: "" | Route };
export const DEFAULT_FILTER: Filter = { status: "open", route: "" };

export const SORT_KEYS = ["title", "status", "route", "target", "source", "created"] as const;
export type SortKey = (typeof SORT_KEYS)[number];
export const SORT_LABEL: Record<SortKey, string> = { title: "タイトル", status: "状態", route: "route", target: "紐づけ先", source: "source", created: "作成日" };

const fm = (i: { fm: Record<string, string | undefined> }, k: string) => (i.fm[k] ?? "").trim();
export const ideaTitle = (i: IdeaLike) => fm(i, "title") || i.name.replace(/^\d{8}-/, "");
export const ideaStatus = (i: IdeaLike) => fm(i, "status") || "新規";
export const ideaRoute = (i: IdeaLike): Route => (fm(i, "route") === "タスク" || fm(i, "route") === "目標" ? (fm(i, "route") as Route) : "単独");

/** task: の値（[[…]]・拡張子なし・別名つきも受ける）→ tasks/<名>.md */
export function taskRef(raw: string): string {
	let t = raw.replace(/^\[\[|\]\]$/g, "").replace(/\|.*$/, "").trim();
	if (!t) return "";
	if (!t.endsWith(".md")) t += ".md";
	return `tasks/${t.split("/").pop()}`;
}
const taskName = (path: string) => path.replace(/^tasks\//, "").replace(/\.md$/, "").replace(/^\d{4}-\d{2}-\d{2}-\d{4}-/, "");

/** 紐づけ先の表示名（route=タスクならタスク名、目標なら目標名、単独なら project） */
export function targetOf(i: IdeaLike): string {
	const r = ideaRoute(i);
	if (r === "タスク") return fm(i, "task") ? taskName(taskRef(fm(i, "task"))) : "";
	if (r === "目標") return fm(i, "goal");
	return fm(i, "project");
}

export type IdeaRow = { path: string; title: string; status: string; route: Route; target: string; source: string; created: string; taskPath: string };

export function ideaRows(ideas: readonly IdeaLike[]): IdeaRow[] {
	return ideas.map((i) => ({
		path: i.path,
		title: ideaTitle(i),
		status: ideaStatus(i),
		route: ideaRoute(i),
		target: targetOf(i),
		source: fm(i, "source"),
		created: fm(i, "created").slice(0, 10),
		taskPath: taskRef(fm(i, "task")),
	}));
}

export function filterRows(rows: readonly IdeaRow[], f: Filter): IdeaRow[] {
	return rows.filter((r) => {
		if (f.status === "open" ? !(r.status === "新規" || r.status === "温め中") : f.status !== "all" && r.status !== f.status) return false;
		return !f.route || r.route === f.route;
	});
}

/** 並べ替え（文字列比較。同順位は作成日の新しい順 → タイトル）。元の配列は変えない */
export function sortRows(rows: readonly IdeaRow[], key: SortKey, dir: 1 | -1): IdeaRow[] {
	const cmp = (a: string, b: string) => a.localeCompare(b, "ja", { numeric: true });
	return [...rows].sort((a, b) => dir * cmp(a[key], b[key]) || cmp(b.created, a.created) || cmp(a.title, b.title));
}

export const parseFilter = (status: string | null, route: string | null): Filter => ({
	status: status === "all" || (STATUSES as readonly string[]).includes(status ?? "") ? (status as StatusFilter) : "open",
	route: (ROUTES as readonly string[]).includes(route ?? "") ? (route as Route) : "",
});

export const parseSort = (raw: string | null): { key: SortKey; dir: 1 | -1 } => {
	const [k, d] = (raw ?? "").split(":");
	return { key: (SORT_KEYS as readonly string[]).includes(k ?? "") ? (k as SortKey) : "created", dir: d === "1" ? 1 : -1 };
};

// ───────── グラフ ─────────

export type IdeaGraphData = { nodes: GraphNode[]; edges: GraphEdge[]; fixed: true; empty: string };
const COL = 110;
const ROW = 130;

/**
 * ノード: アイデア・route=タスクの task・route=目標の goal・project。エッジ: アイデア → 紐づけ先。
 * 配置は固定（上段 = 紐づけ先、中段 = その下にアイデア、下段 = どこにも紐づかない単独のアイデア）。
 */
export function ideaGraph(ideas: readonly IdeaLike[], tasks: readonly TaskLike[]): IdeaGraphData {
	const byPath = new Map(tasks.map((t) => [t.path, t]));
	const hubs = new Map<string, GraphNode>();
	const hubIdeas = new Map<string, string[]>();
	const ideaNodes: GraphNode[] = [];
	const edges: GraphEdge[] = [];
	const loose: GraphNode[] = [];
	for (const i of ideas) {
		const id = `idea:${i.path}`;
		const node: GraphNode = { id, kind: "idea", label: ideaTitle(i), status: ideaStatus(i), path: i.path, always: true };
		const targets: GraphNode[] = [];
		const route = ideaRoute(i);
		if (route === "タスク" && fm(i, "task")) {
			const p = taskRef(fm(i, "task"));
			const t = byPath.get(p);
			targets.push({ id: `task:${p}`, kind: "task", label: taskName(p), status: t ? fm(t, "status") : undefined, path: t?.path, always: true });
		}
		if (route === "目標" && fm(i, "goal")) targets.push({ id: `goal:${fm(i, "goal")}`, kind: "goal", label: fm(i, "goal"), path: "goals.md", always: true });
		if (fm(i, "project")) targets.push({ id: `pj:${fm(i, "project")}`, kind: "project", label: fm(i, "project"), always: true });
		if (!targets.length) {
			loose.push(node);
			continue;
		}
		ideaNodes.push(node);
		targets.forEach((h, k) => {
			if (!hubs.has(h.id)) hubs.set(h.id, h);
			edges.push({ a: id, b: h.id });
			if (k === 0) (hubIdeas.get(h.id) ?? hubIdeas.set(h.id, []).get(h.id)!).push(id);
		});
	}
	// 配置
	const pos = new Map<string, { x: number; y: number }>();
	let x = 0;
	for (const [hid, list] of hubIdeas) {
		const w = Math.max(1, list.length) * COL;
		pos.set(hid, { x: x + w / 2, y: 0 });
		list.forEach((iid, k) => pos.set(iid, { x: x + (k + 0.5) * COL, y: ROW }));
		x += w + COL / 2;
	}
	const perRow = Math.max(4, Math.min(8, Math.ceil(Math.sqrt(loose.length * 2))));
	const lowY = ROW * 2.4;
	loose.forEach((n, k) => pos.set(n.id, { x: (k % perRow) * COL, y: lowY + Math.floor(k / perRow) * (ROW * 0.6) }));
	const place = (n: GraphNode): GraphNode => ({ ...n, ...(pos.get(n.id) ?? { x: 0, y: 0 }) });
	return {
		nodes: [...hubs.values(), ...ideaNodes, ...loose].map(place),
		edges,
		fixed: true,
		empty: "アイデアがまだない（ideas/）",
	};
}

// ───────── 詳細 ─────────

/** 本文の「## 内容」「## 補完」「## 次の一手」を取り出す（なければ空） */
export function ideaSections(body: string): { heading: string; text: string }[] {
	const want = ["内容", "補完", "次の一手"];
	const out: { heading: string; text: string }[] = [];
	let cur: { heading: string; lines: string[] } | null = null;
	const flush = () => {
		if (cur) out.push({ heading: cur.heading, text: cur.lines.join("\n").trim() });
		cur = null;
	};
	for (const l of body.split("\n")) {
		const m = /^##\s+(.+?)\s*$/.exec(l);
		if (m) {
			flush();
			if (want.includes(m[1]!)) cur = { heading: m[1]!, lines: [] };
		} else if (cur) cur.lines.push(l);
	}
	flush();
	return out;
}
