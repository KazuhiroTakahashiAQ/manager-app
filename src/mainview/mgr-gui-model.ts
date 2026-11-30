// mgr 専用 GUI（関係図）のモデル。DOM に触れない純関数。状態判定・待ちの並び・ノード配置・畳み・回答の行き先・周辺の表示要素。
// 文字はノード名の数文字だけ。状態は形・色・動きで表す（view 側）。

import type { Ask } from "../shared/ask";
import { askTermId } from "../shared/ask";
import type { TermInfo, WaitKind, WorkerInfo } from "../shared/types";

export type NodeState = "run" | "wait" | "ok" | "bad" | "idle";
export type NodeKind = "mgr" | "sub" | "worker" | "job" | "fold";
export type GNode = {
	id: string;
	kind: NodeKind;
	/** ノードに出す数文字 */
	label: string;
	/** ホバー・カードの見出し用のフルネーム */
	full: string;
	state: NodeState;
	/** 進捗 0〜1。無ければ null */
	prog: number | null;
	/** 対応するターミナル（タブ）の id */
	termId?: string;
	parent?: string;
	pending: number;
	/** タスクが進んでいない（停滞）。点線のリングにする */
	stalled?: boolean;
	/** 畳んだノード（fold）に含まれる数 */
	folded?: number;
	x: number;
	y: number;
};
export type EdgeType = "ask" | "wait" | "faint";
export type GEdge = { a: string; b: string; type: EdgeType; flow: boolean };

export type Pending = {
	id: string;
	node: string;
	kind: "ask" | "term";
	/** カードの見出し 1 行 */
	title: string;
	/** 「詳しく」で出す奥の文章 */
	detail: string;
	options: { label: string; detail: string; recommended: boolean }[];
	free: boolean;
	created: string;
	ask?: Ask;
	waiting?: WaitKind;
};

export type JobLike = { name: string; title: string; fm: Record<string, string> };
export type TaskLike = { path: string; name: string; fm: Record<string, string> };

/** 数文字のラベル（グラフィーム単位）。空白は詰める */
export function shortLabel(s: string, n = 4): string {
	const t = Array.from(s.replace(/\s+/g, ""));
	return t.length <= n ? t.join("") : t.slice(0, n).join("");
}

export const WAIT_TITLE: Record<WaitKind, string> = { permission: "許可の確認", question: "質問", plan: "計画の承認" };

// ───────── 状態の判定 ─────────

/** タブ（sub mgr / mgr / システム / 自己改善）の状態。待ち（人の対応）が最優先 */
export function termState(t: TermInfo, pending: number, doneTask: boolean, stalled: boolean): NodeState {
	if (pending > 0 || t.waiting) return "wait";
	if (stalled) return "bad";
	if (doneTask) return "ok";
	if (t.active) return "run";
	return "idle";
}

export function workerState(w: Pick<WorkerInfo, "state">): NodeState {
	return w.state === "running" ? "run" : w.state === "done" ? "ok" : "bad"; // stalled / failed / killed
}

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];
const toMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const ymd = (iso: string) => iso.slice(0, 10);

/** その日にジョブが走る日か。毎日・空・平日・曜日の列挙（月,水）。読めなければ null（判定しない） */
export function runsOn(days: string, weekday: number): boolean | null {
	const d = days.trim();
	if (!d || d === "毎日") return true;
	if (d === "平日") return weekday >= 1 && weekday <= 5;
	if (d === "土日" || d === "週末") return weekday === 0 || weekday === 6;
	const list = d.split(/[,、\s]+/).filter(Boolean);
	return list.every((x) => WEEKDAYS.includes(x)) ? list.includes(WEEKDAYS[weekday]!) : null;
}

export type JobHealth = "ok" | "error" | "missed" | "off";

/**
 * ジョブの健康状態。error = 最後の実行が失敗。missed = 今日走るはずの時刻（猶予 30 分）を過ぎても、その時刻以降の実行が無い。
 * 非対話の時刻（time はカンマ区切り）の直近の時刻で判定する。曜日が読めない・時刻が無いときは判定しない。
 */
export function jobHealth(job: Pick<JobLike, "fm">, now: Date): JobHealth {
	const f = job.fm;
	if (f["enabled"] === "false") return "off";
	if ((f["last_status"] ?? "") === "error") return "error";
	const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
	const on = runsOn(f["days"] ?? "", now.getDay());
	const times = (f["time"] ?? "").split(",").map((s) => s.trim().replace(/"/g, "")).filter((s) => /^\d{1,2}:\d{2}$/.test(s)).map((s) => s.padStart(5, "0"));
	if (on !== true || !times.length) return "ok";
	const nowMin = now.getHours() * 60 + now.getMinutes();
	const due = times.filter((t) => toMin(t) + 30 <= nowMin);
	if (!due.length) return "ok";
	const latest = due[due.length - 1]!;
	const last = f["last_run"] ?? "";
	const ran = last.length >= 16 && ymd(last) === today && last.slice(11, 16) >= latest;
	const later = last.length >= 16 && ymd(last) > today;
	return ran || later ? "ok" : "missed";
}

export const jobState = (h: JobHealth): NodeState => (h === "error" || h === "missed" ? "bad" : h === "off" ? "idle" : "ok");

/** 進んでいないタスク（停滞）: status が doing で updated が days 日以上前 */
export function stalledTasks(tasks: readonly TaskLike[], today: string, days = 3): TaskLike[] {
	const t0 = Date.parse(`${today}T00:00:00Z`);
	return tasks.filter((t) => {
		if ((t.fm["status"] ?? "") !== "doing") return false;
		const u = Date.parse(`${(t.fm["updated"] ?? "").slice(0, 10)}T00:00:00Z`);
		return Number.isFinite(u) && (t0 - u) / 86_400_000 >= days;
	});
}

export type ApprovalEntry = { id: string; service: string; approvedAt: string; expiresAt: string; tool: string; target: string };
/** 承認台帳の要約: 有効な承認の件数と、いちばん近い失効までの残り日数。有効が無ければ失効済みの有無 */
export function approvalSummary(entries: readonly ApprovalEntry[], now: Date): { valid: number; minDays: number | null; expiredOnly: boolean } {
	const t = now.getTime();
	const valid = entries.filter((e) => Date.parse(e.expiresAt) > t && Date.parse(e.approvedAt) <= t);
	if (!valid.length) return { valid: 0, minDays: null, expiredOnly: entries.length > 0 };
	const soon = Math.min(...valid.map((e) => Date.parse(e.expiresAt)));
	return { valid: valid.length, minDays: Math.max(0, Math.ceil((soon - t) / 86_400_000)), expiredOnly: false };
}

// ───────── 待ち（対応待ち）の並び・回答の行き先 ─────────

/** 並び: ターミナルの判断待ち（それが止めている）→ 問い（作成の古い順）。同じなら id */
export function sortPending(list: readonly Pending[]): Pending[] {
	return [...list].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "term" ? -1 : 1) || a.created.localeCompare(b.created) || a.id.localeCompare(b.id));
}

export type AnswerRoute = { type: "ask"; askId: string } | { type: "tab"; termId: string } | { type: "none"; reason: string };
/** 回答の行き先: ask は既存の回答経路（handoff で from のセッションへ）。ターミナルの判断待ちは MVP ではタブを開く */
export function answerRoute(p: Pending, termId: string | undefined): AnswerRoute {
	if (p.kind === "ask" && p.ask) return askTermId(p.ask.from) ? { type: "ask", askId: p.ask.id } : { type: "none", reason: "宛先（from）が読めない" };
	if (p.kind === "term" && termId) return { type: "tab", termId };
	return { type: "none", reason: "回答先がない" };
}

/** カードの見出し（質問の 1 行目を 40 字まで） */
export function headline(question: string, max = 40): string {
	const line = (question.split("\n").find((l) => l.trim()) ?? "").replace(/^\s*[-*]\s*/, "").trim();
	const t = Array.from(line);
	return t.length > max ? `${t.slice(0, max - 1).join("")}…` : line;
}

// ───────── グラフ ─────────

export type ModelInput = {
	terms: readonly TermInfo[];
	workers: readonly WorkerInfo[];
	asks: readonly Ask[];
	jobs: readonly JobLike[];
	tasks: readonly TaskLike[];
	/** タスクのパス → 進捗 0〜1 */
	progress: Readonly<Record<string, number>>;
	now: Date;
	/** ターミナル id → 直近に handoff を届けた時刻（ms）。辺に点を流す */
	flow: Readonly<Record<string, number>>;
};
export type Model = { nodes: GNode[]; edges: GEdge[]; pending: Pending[]; stalled: TaskLike[]; jobsBad: number };

const FLOW_MS = 12_000;

export function buildModel(i: ModelInput): Model {
	const nowMs = i.now.getTime();
	const today = `${i.now.getFullYear()}-${String(i.now.getMonth() + 1).padStart(2, "0")}-${String(i.now.getDate()).padStart(2, "0")}`;
	const stalled = stalledTasks(i.tasks, today);
	const stalledPaths = new Set(stalled.map((t) => t.path));
	const taskOf = new Map(i.tasks.map((t) => [t.path, t]));
	const nodes: GNode[] = [];
	const edges: GEdge[] = [];
	const pending: Pending[] = [];
	const nodeOfTerm = new Map<string, string>();
	for (const t of i.terms) nodeOfTerm.set(t.id, `t:${t.id}`);

	// 待ち: ターミナルの判断待ち + ask
	for (const t of i.terms)
		if (t.waiting) pending.push({ id: `w:${t.id}`, node: nodeOfTerm.get(t.id)!, kind: "term", title: `${WAIT_TITLE[t.waiting]}で止まっている`, detail: "許可や質問への答えはターミナルで行います。タブを開いてください。", options: [], free: false, created: "", waiting: t.waiting });
	for (const a of i.asks) {
		if (a.status !== "open") continue;
		const tid = askTermId(a.from);
		const node = (tid && nodeOfTerm.get(tid)) || nodeOfTerm.get("main") || "t:main";
		pending.push({
			id: `a:${a.id}`,
			node,
			kind: "ask",
			title: headline(a.question),
			detail: [a.question, ...a.options.filter((o) => o.detail).map((o) => `${o.label}: ${o.detail}`)].join("\n"),
			options: a.options,
			free: a.free,
			created: a.created,
			ask: a,
		});
	}
	const count = new Map<string, number>();
	for (const p of pending) count.set(p.node, (count.get(p.node) ?? 0) + 1);

	for (const t of i.terms) {
		const id = nodeOfTerm.get(t.id)!;
		const task = t.taskPath ? taskOf.get(t.taskPath) : undefined;
		const done = !!task && (task.fm["status"] === "done" || task.fm["status"] === "dropped");
		const isStalled = !!t.taskPath && stalledPaths.has(t.taskPath);
		const n = count.get(id) ?? 0;
		nodes.push({
			id,
			kind: t.kind === "main" ? "mgr" : "sub",
			label: t.kind === "main" ? "mgr" : shortLabel(t.title),
			full: t.kind === "main" ? "mgr（窓口）" : `${t.title}（${t.kind === "task" ? "sub mgr" : t.kind === "system" ? "システム" : "自己改善"}）`,
			state: termState(t, n, done, isStalled),
			prog: t.taskPath && i.progress[t.taskPath] !== undefined && !done ? i.progress[t.taskPath]! : null,
			termId: t.id,
			pending: n,
			stalled: isStalled || undefined,
			x: 0,
			y: 0,
		});
		if (t.kind !== "main") {
			const flowing = nowMs - (i.flow[t.id] ?? 0) < FLOW_MS;
			edges.push({ a: nodeOfTerm.get("main") ?? "t:main", b: id, type: n ? "wait" : t.active ? "ask" : "faint", flow: flowing });
		}
	}
	// worker はタブ（呼び元）の下に。終わって 2 時間以上たったものは出さない
	for (const w of i.workers) {
		const parent = nodeOfTerm.get(w.termId);
		if (!parent) continue;
		if (w.state === "done" && nowMs - w.updatedAt > 2 * 3600_000) continue;
		const id = `w:${w.id}`;
		nodes.push({ id, kind: "worker", label: shortLabel(w.type, 3), full: `${w.type}（worker）${w.description ? `: ${w.description}` : ""}`, state: workerState(w), prog: null, parent, pending: 0, x: 0, y: 0 });
		edges.push({ a: parent, b: id, type: w.state === "running" ? "ask" : "faint", flow: false });
	}
	let jobsBad = 0;
	for (const j of i.jobs) {
		const h = jobHealth(j, i.now);
		if (h === "error" || h === "missed") jobsBad++;
		const id = `j:${j.name}`;
		nodes.push({ id, kind: "job", label: shortLabel(j.name, 5), full: `${j.title || j.name}（ジョブ${h === "error" ? "・失敗" : h === "missed" ? "・時刻を過ぎても未実行" : ""}）`, state: jobState(h), prog: null, pending: 0, x: 0, y: 0 });
		edges.push({ a: nodeOfTerm.get("main") ?? "t:main", b: id, type: "faint", flow: false });
	}
	return { nodes, edges, pending: sortPending(pending), stalled, jobsBad };
}

/** 完了・待機のノードを、多いときだけ 1 つにまとめる（待ち・作業中・失敗は残す）。sub mgr は max 件まで、ジョブは jobMax 件まで */
export function foldNodes(m: { nodes: GNode[]; edges: GEdge[] }, opt: { subMax: number; jobMax: number }, expanded = false): { nodes: GNode[]; edges: GEdge[]; folded: GNode[] } {
	if (expanded) return { nodes: m.nodes, edges: m.edges, folded: [] };
	const quiet = (n: GNode) => (n.state === "ok" || n.state === "idle") && n.pending === 0 && !n.stalled;
	const drop = new Set<string>();
	const folded: GNode[] = [];
	for (const [kind, max] of [["sub", opt.subMax], ["job", opt.jobMax]] as const) {
		const all = m.nodes.filter((n) => n.kind === kind);
		if (all.length <= max) continue;
		const keep = all.filter((n) => !quiet(n)).length;
		let room = Math.max(0, max - keep - 1);
		for (const n of all.filter(quiet)) {
			if (room > 0) room--;
			else (drop.add(n.id), folded.push(n));
		}
	}
	if (!drop.size) return { nodes: m.nodes, edges: m.edges, folded: [] };
	const nodes = m.nodes.filter((n) => !drop.has(n.id) && !(n.parent && drop.has(n.parent)));
	const edges = m.edges.filter((e) => nodes.some((n) => n.id === e.a) && nodes.some((n) => n.id === e.b));
	for (const kind of ["sub", "job"] as const) {
		const f = folded.filter((n) => n.kind === kind);
		if (f.length) nodes.push({ id: `fold:${kind}`, kind: "fold", label: `+${f.length}`, full: `${kind === "sub" ? "完了・待機の sub mgr" : "待機・成功のジョブ"} ${f.length} 件（押すと開く）`, state: "idle", prog: null, pending: 0, folded: f.length, x: 0, y: 0 });
	}
	return { nodes, edges, folded };
}

export const VIEW_W = 480;

/** 配置（viewBox の座標）。mgr は上端中央、sub mgr は 3 列で段、worker は親の下（最大 2 つ）、ジョブは最下段（4 列）。高さを返す */
export function layoutNodes(nodes: GNode[]): number {
	const mgr = nodes.find((n) => n.kind === "mgr");
	if (mgr) Object.assign(mgr, { x: VIEW_W / 2, y: 58 });
	const subs = nodes.filter((n) => n.kind === "sub" || (n.kind === "fold" && n.id === "fold:sub"));
	const colX = [80, 240, 400];
	let y = 190;
	for (let r = 0; r * 3 < subs.length; r++) {
		const row = subs.slice(r * 3, r * 3 + 3);
		const xs = row.length === 3 ? colX : row.length === 2 ? [140, 340] : [240];
		const hasWorker = row.some((s) => nodes.some((w) => w.kind === "worker" && w.parent === s.id));
		row.forEach((s, k) => {
			s.x = xs[k]!;
			s.y = y;
			const ws = nodes.filter((w) => w.kind === "worker" && w.parent === s.id);
			ws.forEach((w, wi) => {
				w.x = s.x + (wi === 0 ? 0 : 38) - (ws.length > 1 ? 19 : 0);
				w.y = y + 92 + (wi === 0 ? 0 : 0);
			});
		});
		y += hasWorker ? 190 : 120;
	}
	const jobs = nodes.filter((n) => n.kind === "job" || n.id === "fold:job");
	const jx = [90, 210, 330, 450].slice(0, 4);
	jobs.forEach((j, k) => {
		j.x = jx[k % 4]!;
		j.y = y + 50 + Math.floor(k / 4) * 90;
	});
	return jobs.length ? y + 50 + Math.floor((jobs.length - 1) / 4) * 90 + 60 : y + 20;
}

