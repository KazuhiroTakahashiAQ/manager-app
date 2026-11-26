// 「アイデア」タブ（表 ⇄ グラフ、状態と route で絞り込み、行やノードを押すと右に詳細）。
// 作りは関係者タブ（people-tab.ts）に合わせる。描画は見えているときだけ。データが変わっていなければ描き直さない。

import { IdeaGraph, type GraphNode } from "./graph";
import { closeDetail, deselect, detailVisible, initialPanes, select, type Panes } from "./people-panes";
import {
	ROUTES,
	SORT_KEYS,
	SORT_LABEL,
	STATUSES,
	filterRows,
	ideaGraph,
	ideaRows,
	ideaSections,
	parseFilter,
	parseSort,
	sortRows,
	type Filter,
	type IdeaLike,
	type SortKey,
	type TaskLike,
} from "./ideas-view";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

type Hooks = {
	openNote: (path: string) => void;
	talk: (path: string, text: string) => void;
	readDoc: (path: string) => Promise<{ body: string } | null>;
	/** Markdown → サニタイズ済みの HTML */
	md: (text: string) => string;
	load: (key: string) => string | null;
	store: (key: string, value: string) => void;
};

export class IdeasTab {
	readonly el: HTMLDivElement;
	private ideas: IdeaLike[] = [];
	private tasks: TaskLike[] = [];
	private sig = "";
	private visible = false;
	private view: "graph" | "table";
	private filter: Filter;
	private sort: { key: SortKey; dir: 1 | -1 };
	private sel = "";
	private panes: Panes = initialPanes();
	/** タスクの「アイデア n」から来たとき、そのタスクの分だけに絞る */
	private taskFocus = "";
	private graph: IdeaGraph;

	constructor(private h: Hooks) {
		this.view = h.load("ideasTabView") === "graph" ? "graph" : "table";
		this.filter = parseFilter(h.load("ideasStatus"), h.load("ideasRoute"));
		this.sort = parseSort(h.load("ideasSort"));
		this.el = document.createElement("div");
		this.el.className = "reader-people reader-ideas";
		this.el.hidden = true;
		this.graph = new IdeaGraph(
			(n) => this.pick(n),
			undefined,
			() => this.clearSel(),
		);
		this.el.addEventListener("click", (e) => this.click(e));
		this.el.addEventListener("change", (e) => this.change(e));
		document.addEventListener("keydown", (e) => {
			if (!this.visible || e.key !== "Escape" || !this.sel) return;
			const el = e.target as HTMLElement | null;
			if (el && (el.tagName === "INPUT" || el.tagName === "SELECT" || el.tagName === "TEXTAREA")) return;
			this.clearSel();
		});
	}

	setData(ideas: IdeaLike[], tasks: TaskLike[]) {
		const sig = JSON.stringify([ideas.map((i) => [i.path, i.mtime]), tasks.map((t) => [t.path, t.fm["status"]])]);
		this.ideas = ideas;
		this.tasks = tasks;
		if (sig === this.sig) return;
		this.sig = sig;
		if (this.visible) this.render();
	}

	setVisible(v: boolean) {
		this.visible = v;
		this.el.hidden = !v;
		if (v) this.render();
	}

	/** タスクの「アイデア n」から：表にして、そのタスクの分だけ出す */
	focusTask(taskPath: string) {
		this.taskFocus = taskPath;
		this.view = "table";
		this.h.store("ideasTabView", this.view);
		this.filter = { status: "all", route: "" };
		if (this.visible) this.render();
	}

	private render() {
		const graph = this.view === "graph";
		const opt = (v: string, label: string, cur: string) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(label)}</option>`;
		const statuses = [opt("open", "新規・温め中", this.filter.status), opt("all", "すべて", this.filter.status), ...STATUSES.map((s) => opt(s, s, this.filter.status))].join("");
		const routes = [opt("", "すべて", this.filter.route), ...ROUTES.map((r) => opt(r, r, this.filter.route))].join("");
		const chip = this.taskFocus
			? `<span class="pp-f">タスク: ${esc(this.taskFocus.replace(/^tasks\//, "").replace(/\.md$/, ""))} <button type="button" class="link" data-id-unfocus>解除</button></span>`
			: "";
		this.el.innerHTML = `<div class="pp-bar">
			<span class="vt"><button type="button" data-iv="graph" aria-pressed="${graph}">グラフ</button><button type="button" data-iv="table" aria-pressed="${!graph}">表</button></span>
			<label class="pp-f">状態 <select data-id-status>${statuses}</select></label>
			<label class="pp-f">route <select data-id-route>${routes}</select></label>${chip}
		</div>
		<div class="pp-main"><div class="pp-view" id="id-view"></div><aside class="pp-detail" id="id-detail"></aside></div>`;
		const host = this.el.querySelector<HTMLElement>("#id-view")!;
		if (graph) {
			const g = ideaGraph(this.visibleIdeas(), this.tasks);
			host.innerHTML = `<div class="pp-graph"></div><p class="igraph-legend"><span class="lg idea">アイデア</span><span class="lg task">タスク</span><span class="lg goal">目標</span><span class="lg project">PJ</span><span class="hint">上段 = 紐づけ先、中段 = そのアイデア、下段 = どこにも紐づかない単独。ホバーでつながりを強調・押すと詳細</span></p>`;
			this.graph.setData(g.nodes, g.edges, g.empty, { fixed: true });
			host.querySelector<HTMLElement>(".pp-graph")!.appendChild(this.graph.el);
			this.graph.refresh();
		} else host.innerHTML = this.tableHtml();
		this.renderDetail();
	}

	/** 絞り込み後のアイデア（グラフも同じ絞り込みに従う） */
	private visibleIdeas(): IdeaLike[] {
		const keep = new Set(filterRows(ideaRows(this.ideas), this.filter).filter((r) => !this.taskFocus || r.taskPath === this.taskFocus).map((r) => r.path));
		return this.ideas.filter((i) => keep.has(i.path));
	}

	private tableHtml(): string {
		const rows = sortRows(
			filterRows(ideaRows(this.ideas), this.filter).filter((r) => !this.taskFocus || r.taskPath === this.taskFocus),
			this.sort.key,
			this.sort.dir,
		);
		const head = SORT_KEYS.map((k) => {
			const on = this.sort.key === k;
			return `<th><button type="button" data-sort="${k}" aria-sort="${on ? (this.sort.dir === 1 ? "ascending" : "descending") : "none"}">${SORT_LABEL[k]}${on ? (this.sort.dir === 1 ? " ▲" : " ▼") : ""}</button></th>`;
		}).join("");
		const body = rows
			.map(
				(r) => `<tr data-row="${esc(r.path)}" class="${r.path === this.sel ? "sel" : ""}"><td class="nm">${esc(r.title)}</td><td>${esc(r.status)}</td><td>${esc(r.route)}</td><td>${esc(r.target || "—")}</td><td>${esc(r.source || "—")}</td><td>${esc(r.created || "—")}</td></tr>`,
			)
			.join("");
		const none = this.ideas.length ? "条件に合うアイデアがない" : "まだない。思いつきは mgr・sub mgr のどこで話しても、ここに積まれる（ideas/）";
		return `<div class="pp-table"><table><thead><tr>${head}</tr></thead><tbody>${body || `<tr><td colspan="6" class="dim">${none}</td></tr>`}</tbody></table></div>`;
	}

	// ───────── 詳細 ─────────

	private renderDetail() {
		const el = this.el.querySelector<HTMLElement>("#id-detail");
		if (!el) return;
		const show = detailVisible(this.panes);
		el.hidden = !show;
		if (!show) return void (el.innerHTML = "");
		const i = this.ideas.find((x) => x.path === this.sel);
		if (!i) return void (el.innerHTML = `<button type="button" class="pp-fold pp-close" data-pp-detail-close aria-label="詳細を閉じる">閉じる ›</button><p class="pp-hint">ノードか行を押すと詳細</p>`);
		const r = ideaRows([i])[0]!;
		const prop = (k: string, v: string) => `<dt>${k}</dt><dd>${esc(v || "—")}</dd>`;
		el.innerHTML = `<button type="button" class="pp-fold pp-close" data-pp-detail-close title="詳細を閉じる（Esc は選択を外す）" aria-label="詳細を閉じる">閉じる ›</button>
			<h3>${esc(r.title)}</h3>
			<dl class="pp-props">${prop("状態", r.status)}${prop("route", r.route)}${prop("紐づけ先", r.target)}${prop("PJ", i.fm["project"] ?? "")}${prop("source", r.source)}${prop("作成", r.created)}${prop("更新", i.fm["updated"] ?? "")}</dl>
			<div class="id-body"><p class="dim">読み込み中…</p></div>
			<p class="pp-act"><button type="button" data-open-note="${esc(i.path)}">ノートを開く</button><button type="button" class="quiet" data-talk="${esc(i.path)}">話す</button></p>`;
		const path = i.path;
		void this.h.readDoc(path).then((doc) => {
			if (this.sel !== path) return; // 読んでいる間に別の行へ移った
			const box = this.el.querySelector<HTMLElement>("#id-detail .id-body");
			if (!box) return;
			const secs = doc ? ideaSections(doc.body).filter((s) => s.text) : [];
			box.innerHTML = secs.length ? secs.map((s) => `<h4>${esc(s.heading)}</h4><div class="md">${this.h.md(s.text)}</div>`).join("") : `<p class="dim">本文はまだない</p>`;
		});
	}

	private setSel(path: string) {
		this.sel = path;
		this.panes = path ? select(this.panes) : deselect(this.panes);
	}

	private clearSel() {
		if (!this.sel) return;
		this.setSel("");
		this.el.querySelectorAll("tr.sel").forEach((x) => x.classList.remove("sel"));
		this.renderDetail();
	}

	private pick(n: GraphNode) {
		if (n.kind === "idea" && n.path) {
			this.setSel(n.path);
			return this.renderDetail();
		}
		if (n.path) this.h.openNote(n.path);
	}

	private click(e: Event) {
		const t = e.target as HTMLElement;
		const iv = t.closest<HTMLElement>("[data-iv]");
		if (iv) {
			this.view = iv.dataset["iv"] === "graph" ? "graph" : "table";
			this.h.store("ideasTabView", this.view);
			return this.render();
		}
		if (t.closest("[data-id-unfocus]")) {
			this.taskFocus = "";
			return this.render();
		}
		if (t.closest("[data-pp-detail-close]")) {
			this.panes = closeDetail(this.panes);
			return this.renderDetail();
		}
		const sort = t.closest<HTMLElement>("[data-sort]");
		if (sort) {
			const key = sort.dataset["sort"] as SortKey;
			this.sort = this.sort.key === key ? { key, dir: this.sort.dir === 1 ? -1 : 1 } : { key, dir: 1 };
			this.h.store("ideasSort", `${this.sort.key}:${this.sort.dir}`);
			return this.render();
		}
		const row = t.closest<HTMLElement>("[data-row]");
		if (row) {
			this.setSel(row.dataset["row"]!);
			this.el.querySelectorAll("tr.sel").forEach((x) => x.classList.remove("sel"));
			row.classList.add("sel");
			return this.renderDetail();
		}
		const open = t.closest<HTMLElement>("[data-open-note]");
		if (open) return this.h.openNote(open.dataset["openNote"]!);
		const talk = t.closest<HTMLElement>("[data-talk]");
		if (talk) {
			const path = talk.dataset["talk"]!;
			return this.h.talk(path, this.ideas.find((x) => x.path === path)?.summary ?? "");
		}
	}

	private change(e: Event) {
		const t = e.target;
		if (!(t instanceof HTMLSelectElement)) return;
		if (t.hasAttribute("data-id-status")) {
			this.filter = parseFilter(t.value, this.filter.route);
			this.h.store("ideasStatus", this.filter.status);
		} else if (t.hasAttribute("data-id-route")) {
			this.filter = parseFilter(this.filter.status, t.value);
			this.h.store("ideasRoute", this.filter.route);
		} else return;
		this.render();
	}
}
