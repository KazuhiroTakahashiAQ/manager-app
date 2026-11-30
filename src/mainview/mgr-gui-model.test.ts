import { describe, expect, test } from "bun:test";
import type { Ask } from "../shared/ask";
import type { TermInfo, WorkerInfo } from "../shared/types";
import { answerRoute, approvalSummary, buildModel, foldNodes, headline, jobHealth, layoutNodes, runsOn, shortLabel, sortPending, stalledTasks, termState, type GNode, type Pending } from "./mgr-gui-model";

const NOW = new Date("2026-12-01T10:00:00"); // 火曜
const term = (o: Partial<TermInfo>): TermInfo => ({ id: "main", kind: "main", title: "mgr", taskPath: null, running: true, active: false, unread: false, waiting: null, ...o }) as TermInfo;
const ask = (o: Partial<Ask>): Ask => ({ id: "1", from: "main", task: "", question: "会場を 1 つに決める\n背景…", options: [], free: true, due: "", created: "2026-12-01T09:00:00", status: "open", answer: "", inferred: false, ...o });
const worker = (o: Partial<WorkerInfo>): WorkerInfo => ({ id: "w1", termId: "main", type: "researcher", description: "d", state: "running", lastTool: "", startedAt: 0, updatedAt: NOW.getTime(), endedAt: 0, ...o });
const base = { terms: [term({})], workers: [], asks: [], jobs: [], tasks: [], progress: {}, now: NOW, flow: {} };

describe("状態の判定", () => {
	test("待ち（ask・判断待ち）が最優先 > 停滞 > 完了 > 作業中 > 待機", () => {
		expect(termState(term({ active: true }), 1, false, false)).toBe("wait");
		expect(termState(term({ waiting: "permission" }), 0, false, false)).toBe("wait");
		expect(termState(term({ active: true }), 0, false, true)).toBe("bad");
		expect(termState(term({ active: true }), 0, true, false)).toBe("ok");
		expect(termState(term({ active: true }), 0, false, false)).toBe("run");
		expect(termState(term({}), 0, false, false)).toBe("idle");
	});
	test("ラベルは数文字（空白を詰める）", () => {
		expect(shortLabel("ウェビナー開催")).toBe("ウェビナ");
		expect(shortLabel("a b c", 4)).toBe("abc");
		expect(shortLabel("", 4)).toBe("");
	});
	test("ジョブ: error は失敗。今日走るはずの時刻（猶予 30 分）を過ぎて未実行なら missed。停止中は off", () => {
		const j = (fm: Record<string, string>) => ({ fm });
		expect(jobHealth(j({ last_status: "error" }), NOW)).toBe("error");
		expect(jobHealth(j({ enabled: "false" }), NOW)).toBe("off");
		expect(jobHealth(j({ time: "03:00", days: "", last_run: "2026-12-01T03:00", last_status: "ok" }), NOW)).toBe("ok");
		expect(jobHealth(j({ time: "03:00", days: "", last_run: "2026-11-30T03:00", last_status: "ok" }), NOW)).toBe("missed");
		expect(jobHealth(j({ time: "09:00,10:00,11:00", days: "平日", last_run: "2026-12-01T09:00" }), NOW)).toBe("ok"); // 10:00 は猶予内
		expect(jobHealth(j({ time: "09:00,10:00", days: "平日", last_run: "2026-12-01T08:00" }), new Date("2026-12-01T10:40:00"))).toBe("missed");
		expect(jobHealth(j({ time: "09:00", days: "土日", last_run: "" }), NOW)).toBe("ok"); // 今日は走らない日
		expect(jobHealth(j({ time: "09:00", days: "謎", last_run: "" }), NOW)).toBe("ok"); // 読めなければ判定しない
		expect(runsOn("月,水", 3)).toBe(true);
		expect(runsOn("月,水", 2)).toBe(false);
	});
	test("停滞: doing で updated が 3 日以上前", () => {
		const t = (status: string, updated: string) => ({ path: `tasks/${updated}.md`, name: updated, fm: { status, updated } });
		const r = stalledTasks([t("doing", "2026-11-28"), t("doing", "2026-11-30"), t("todo", "2026-11-01"), t("doing", "")], "2026-12-01");
		expect(r.map((x) => x.name)).toEqual(["2026-11-28"]);
	});
	test("承認台帳の要約: 有効な件数・残り日数・失効のみ", () => {
		const e = (a: string, x: string) => ({ id: a, service: "sheets", approvedAt: a, expiresAt: x, tool: "", target: "" });
		expect(approvalSummary([e("2026-11-28T00:00:00Z", "2026-12-05T00:00:00Z")], NOW)).toEqual({ valid: 1, minDays: 4, expiredOnly: false });
		expect(approvalSummary([e("2026-11-01T00:00:00Z", "2026-11-08T00:00:00Z")], NOW)).toEqual({ valid: 0, minDays: null, expiredOnly: true });
		expect(approvalSummary([], NOW)).toEqual({ valid: 0, minDays: null, expiredOnly: false });
	});
});

describe("待ちの並び・回答の行き先", () => {
	const p = (o: Partial<Pending>): Pending => ({ id: "a", node: "t:main", kind: "ask", title: "", detail: "", options: [], free: true, created: "", ...o });
	test("判断待ち（term）が先、問いは作成の古い順", () => {
		const r = sortPending([p({ id: "a2", created: "2026-12-01T09:10:00" }), p({ id: "t", kind: "term", created: "" }), p({ id: "a1", created: "2026-12-01T09:00:00" })]);
		expect(r.map((x) => x.id)).toEqual(["t", "a1", "a2"]);
	});
	test("行き先: ask は既存の回答経路。ターミナルの判断待ちはタブを開く。宛先不明は none", () => {
		expect(answerRoute(p({ kind: "ask", ask: ask({ id: "x", from: "tasks/A.md" }) }), "task:tasks/A.md")).toEqual({ type: "ask", askId: "x" });
		expect(answerRoute(p({ kind: "ask", ask: ask({ from: "???" }) }), undefined).type).toBe("none");
		expect(answerRoute(p({ kind: "term" }), "system")).toEqual({ type: "tab", termId: "system" });
		expect(answerRoute(p({ kind: "term" }), undefined).type).toBe("none");
	});
	test("見出しは質問の 1 行目を 40 字まで", () => {
		expect(headline("会場を 1 つに決める\n背景")).toBe("会場を 1 つに決める");
		expect(headline("- 箇条書き")).toBe("箇条書き");
		expect(headline("あ".repeat(60)).length).toBe(40);
	});
});

describe("buildModel", () => {
	const sys = term({ id: "system", kind: "system", title: "システム改修", active: true });
	const web = term({ id: "task:tasks/W.md", kind: "task", title: "ウェビナー開催", taskPath: "tasks/W.md" });
	test("mgr + sub mgr（辺は mgr から）。ask の from でノードに待ちが付き、状態が wait になる", () => {
		const m = buildModel({ ...base, terms: [term({}), sys, web], asks: [ask({ from: "tasks/W.md" })], progress: { "tasks/W.md": 0.3 } });
		const w = m.nodes.find((n) => n.termId === "task:tasks/W.md")!;
		expect([w.kind, w.state, w.pending, w.prog]).toEqual(["sub", "wait", 1, 0.3]);
		expect(m.nodes.find((n) => n.termId === "system")!.state).toBe("run");
		expect(m.edges.find((e) => e.b === w.id)!.type).toBe("wait");
		expect(m.pending[0]!.node).toBe(w.id);
	});
	test("from が読めない・タブの無い ask は mgr のノードに付く。回答済みは出さない", () => {
		const m = buildModel({ ...base, asks: [ask({ from: "tasks/無い.md" }), ask({ id: "2", status: "answered" })] });
		expect(m.pending).toHaveLength(1);
		expect(m.pending[0]!.node).toBe("t:main");
	});
	test("worker は呼び元の子。終わって 2 時間以上たったものは出さない", () => {
		const m = buildModel({ ...base, terms: [term({}), sys], workers: [worker({ termId: "system" }), worker({ id: "w2", termId: "system", state: "done", updatedAt: NOW.getTime() - 3 * 3600_000 }), worker({ id: "w3", termId: "無い" })] });
		expect(m.nodes.filter((n) => n.kind === "worker").map((n) => [n.id, n.parent])).toEqual([["w:w1", "t:system"]]);
	});
	test("ジョブの失敗・取りこぼしは bad。件数を返す", () => {
		const m = buildModel({ ...base, jobs: [{ name: "eod", title: "eod", fm: { time: "03:00", days: "", last_run: "2026-11-30T03:00" } }, { name: "slack", title: "s", fm: { last_status: "error" } }, { name: "ok", title: "o", fm: { time: "03:00", last_run: "2026-12-01T03:00" } }] });
		expect(m.nodes.filter((n) => n.kind === "job").map((n) => n.state)).toEqual(["bad", "bad", "ok"]);
		expect(m.jobsBad).toBe(2);
	});
	test("handoff を届けた直後は辺に点を流す（12 秒）", () => {
		const m = buildModel({ ...base, terms: [term({}), sys], flow: { system: NOW.getTime() - 3000 } });
		expect(m.edges[0]!.flow).toBe(true);
		expect(buildModel({ ...base, terms: [term({}), sys], flow: { system: NOW.getTime() - 20_000 } }).edges[0]!.flow).toBe(false);
	});
	test("停滞中のタスクの sub mgr は stalled（bad）", () => {
		const m = buildModel({ ...base, terms: [term({}), web], tasks: [{ path: "tasks/W.md", name: "W", fm: { status: "doing", updated: "2026-11-20" } }] });
		const w = m.nodes.find((n) => n.kind === "sub")!;
		expect([w.state, w.stalled]).toEqual(["bad", true]);
		expect(m.stalled).toHaveLength(1);
	});
});

describe("畳みと配置", () => {
	const mk = (n: number, state: GNode["state"], kind: GNode["kind"] = "sub", extra: Partial<GNode> = {}): GNode[] => Array.from({ length: n }, (_, i) => ({ id: `${kind}${state}${i}`, kind, label: "x", full: "x", state, prog: null, pending: 0, x: 0, y: 0, ...extra }));
	test("sub mgr が多いときだけ、完了・待機を 1 つにまとめる。待ち・作業中・失敗は残す", () => {
		const nodes = [...mk(1, "run", "mgr"), ...mk(2, "wait"), ...mk(1, "run"), ...mk(6, "ok"), ...mk(3, "idle")];
		nodes.filter((n) => n.state === "wait").forEach((n) => (n.pending = 1));
		const r = foldNodes({ nodes, edges: [] }, { subMax: 6, jobMax: 4 });
		const subs = r.nodes.filter((n) => n.kind === "sub");
		expect(subs.filter((n) => n.state === "wait" || n.state === "run")).toHaveLength(3);
		expect(r.nodes.find((n) => n.id === "fold:sub")!.folded).toBe(r.folded.length);
		expect(subs.length + 1).toBeLessThanOrEqual(7);
		expect(foldNodes({ nodes, edges: [] }, { subMax: 6, jobMax: 4 }, true).nodes).toHaveLength(nodes.length); // 展開
	});
	test("少ないときは畳まない。畳んだ sub mgr の worker も消える", () => {
		const few = [...mk(1, "run", "mgr"), ...mk(3, "ok")];
		expect(foldNodes({ nodes: few, edges: [] }, { subMax: 6, jobMax: 4 }).nodes).toHaveLength(4);
		const subs = mk(8, "ok");
		const w: GNode = { id: "w", kind: "worker", label: "w", full: "w", state: "ok", prog: null, parent: subs[7]!.id, pending: 0, x: 0, y: 0 };
		const r = foldNodes({ nodes: [...mk(1, "run", "mgr"), ...subs, w], edges: [] }, { subMax: 6, jobMax: 4 });
		expect(r.nodes.some((n) => n.id === "w")).toBe(false);
	});
	test("配置: mgr は上端中央、sub mgr は 3 列、worker は親の下、ジョブは最下段。高さを返す", () => {
		const subs = mk(4, "run");
		const nodes = [...mk(1, "run", "mgr"), ...subs, ...mk(1, "run", "worker", { parent: subs[0]!.id }), ...mk(2, "ok", "job")];
		const h = layoutNodes(nodes);
		expect([nodes[0]!.x, nodes[0]!.y]).toEqual([240, 58]);
		expect(subs.slice(0, 3).map((s) => s.x)).toEqual([80, 240, 400]);
		expect(subs[3]!.y).toBeGreaterThan(subs[0]!.y);
		const wk = nodes.find((n) => n.kind === "worker")!;
		expect(wk.y).toBeGreaterThan(subs[0]!.y);
		const jobs = nodes.filter((n) => n.kind === "job");
		expect(jobs[0]!.y).toBeGreaterThan(subs[3]!.y);
		expect(h).toBeGreaterThan(jobs[0]!.y);
	});
});
