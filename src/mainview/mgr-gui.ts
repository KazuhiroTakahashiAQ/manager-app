// mgr 専用 GUI（関係図）の画面。判定・配置・畳みは mgr-gui-model.ts（純関数）。ここは DOM の描画と操作だけ。
// 縦長 1 画面: 上部バー（件数・承認・次の予定）→ 関係図 → ノードを押したときだけ最小のカード → 下端に mgr への入力欄。

import type { ApprovalEntry } from "./mgr-gui-model";
import { approvalSummary, buildModel, foldNodes, layoutNodes, type GNode, type Model, type ModelInput, type Pending, VIEW_W } from "./mgr-gui-model";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const NS = "http://www.w3.org/2000/svg";

export type GuiDeps = {
	/** ask に回答する（既存の回答経路: handoff でそのセッションへ） */
	answer: (askId: string, text: string, termId: string | undefined) => Promise<boolean>;
	openTab: (termId: string) => void;
	/** mgr への入力（ターミナルの mgr セッションへ） */
	sendMgr: (text: string) => void;
	revoke: (approvalId: string) => Promise<boolean>;
};
export type GuiInput = ModelInput & { approvals: readonly ApprovalEntry[] };

const GLYPH: Record<GNode["state"], string> = { run: "M-5,0 A5,5 0 1 1 0,5", wait: "M0,-6 V1 M0,6 V6.6", ok: "M-5,0 L-1.5,3.5 L5.5,-4", bad: "M-5,-5 L5,5 M5,-5 L-5,5", idle: "M-5,0 H5" };
const STATE_TEXT: Record<GNode["state"], string> = { run: "作業中", wait: "人の対応待ち", ok: "完了", bad: "失敗・停滞", idle: "待機" };

function glyphSvg(st: GNode["state"], size: number): string {
	return `<svg viewBox="-10 -10 20 20" width="${size}" height="${size}" class="g-${st}"><path class="gl" d="${GLYPH[st]}"/></svg>`;
}

export class MgrGui {
	private model: Model | null = null;
	private input: GuiInput | null = null;
	private sel: string | null = null;
	private expanded = false;
	private cardIndex = 0;
	private more = false;
	private apOpen = false;
	private revokeArm = "";
	/** 回答を送ったばかりの ask の id → 送った言葉（ask が消えるまで「送った」を出す） */
	private sent = new Map<string, { text: string; at: number }>();
	private bar!: HTMLElement;
	private svg!: SVGSVGElement;
	private card!: HTMLElement;
	private pop!: HTMLElement;

	constructor(private root: HTMLElement, private deps: GuiDeps) {
		root.classList.add("mgrgui");
		root.innerHTML = `<div class="mg-bar"></div><div class="mg-stage"><svg class="mg-graph" viewBox="0 0 ${VIEW_W} 560" preserveAspectRatio="xMidYMin meet"></svg><div class="mg-pop" hidden></div><div class="mg-card" hidden></div></div>
			<div class="mg-chat"><input class="mg-ci" placeholder="mgr に話す（Enter で送信）"><button type="button" class="mg-cs">送信</button></div>`;
		this.bar = root.querySelector(".mg-bar")!;
		this.svg = root.querySelector<SVGSVGElement>(".mg-graph")!;
		this.card = root.querySelector(".mg-card")!;
		this.pop = root.querySelector(".mg-pop")!;
		const ci = root.querySelector<HTMLInputElement>(".mg-ci")!;
		const send = () => {
			const v = ci.value.trim();
			if (!v) return;
			ci.value = "";
			this.deps.sendMgr(v);
		};
		root.querySelector(".mg-cs")!.addEventListener("click", send);
		ci.addEventListener("keydown", (e) => {
			if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) send();
			e.stopPropagation();
		});
		this.bar.addEventListener("click", (e) => this.onBar(e.target as HTMLElement));
		this.pop.addEventListener("click", (e) => this.onPop(e.target as HTMLElement));
		this.card.addEventListener("click", (e) => this.onCard(e.target as HTMLElement));
		this.card.addEventListener("keydown", (e) => {
			const inp = (e.target as HTMLElement).closest<HTMLInputElement>("[data-free]");
			if (inp && e.key === "Enter" && !e.isComposing && e.keyCode !== 229) this.answerFree(inp);
			e.stopPropagation();
		});
	}

	/** データが変わったときに呼ぶ。盤面を描き直す（入力中の自由回答欄は、描き直さず値を保つ） */
	update(input: GuiInput) {
		this.input = input;
		const raw = buildModel(input);
		const f = foldNodes(raw, { subMax: 6, jobMax: 4 }, this.expanded);
		const nodes = f.nodes;
		const height = layoutNodes(nodes);
		this.model = { ...raw, nodes, edges: f.edges };
		this.svg.setAttribute("viewBox", `0 0 ${VIEW_W} ${Math.max(300, height)}`);
		for (const [id, s] of this.sent) if (!input.asks.some((a) => a.id === id) && Date.now() - s.at > 6000) this.sent.delete(id);
		this.draw();
		this.renderBar();
		this.renderCard();
	}

	// ───────── 上部バー ─────────
	private renderBar() {
		const m = this.model!;
		const i = this.input!;
		const wait = m.pending.length;
		const run = m.nodes.filter((n) => n.state === "run").length;
		const bad = m.nodes.filter((n) => n.state === "bad").length + m.stalled.filter((t) => !m.nodes.some((n) => n.stalled && n.termId && t.path && n.full.includes(t.name))).length;
		const ap = approvalSummary(i.approvals, i.now);
		const apText = ap.valid ? `承認 あと${ap.minDays}日` : ap.expiredOnly ? "承認 失効" : "承認 なし";
		this.bar.innerHTML = `<button type="button" class="mg-chip hot" data-next title="対応待ち。押すと次の待ちのノードへ" data-n="${wait}">${glyphSvg("wait", 14)}${wait}</button>
			<span class="mg-chip" title="作業中">${glyphSvg("run", 14)}${run}</span>
			<span class="mg-chip bad${bad ? "" : " zero"}" title="失敗・停滞（ジョブの失敗と取りこぼし ${m.jobsBad}、止まっているタスク ${m.stalled.length}）">${glyphSvg("bad", 14)}${bad}</span>
			<span class="mg-sp"></span>
			<button type="button" class="mg-chip ap${ap.valid ? "" : " zero"}" data-ap title="外部書き込みの承認台帳（Sheets は 7 日）。押すと一覧と取り消し">${apText}</button>`;
		this.renderPop();
	}
	private renderPop() {
		this.pop.hidden = !this.apOpen;
		if (!this.apOpen) return;
		const es = this.input!.approvals;
		const t = this.input!.now.getTime();
		this.pop.innerHTML = es.length
			? es.map((e) => {
					const left = Math.ceil((Date.parse(e.expiresAt) - t) / 86_400_000);
					return `<div class="mg-ap"><div><b>${esc(e.service === "sheets" ? "Sheets の書き込み" : e.service)}</b><br><span>${left > 0 ? `あと ${left} 日（${e.expiresAt.slice(0, 10)} まで）` : "失効"} ・ ${esc(e.target)}</span></div><button type="button" data-revoke="${esc(e.id)}" class="${this.revokeArm === e.id ? "arm" : ""}">${this.revokeArm === e.id ? "本当に取り消す" : "取り消し"}</button></div>`;
				}).join("")
			: '<div class="mg-ap"><span>承認はありません（Sheets への書き込みは毎回確認されます）</span></div>';
	}
	private onBar(t: HTMLElement) {
		if (t.closest("[data-ap]")) {
			this.apOpen = !this.apOpen;
			this.revokeArm = "";
			return this.renderPop();
		}
		if (t.closest("[data-next]")) {
			const p = this.model!.pending;
			if (!p.length) return;
			const cur = p.findIndex((x) => x.node === this.sel);
			this.select(p[(cur + 1) % p.length]!.node);
		}
	}
	private onPop(t: HTMLElement) {
		const b = t.closest<HTMLElement>("[data-revoke]");
		if (!b) return;
		const id = b.dataset["revoke"]!;
		if (this.revokeArm !== id) {
			this.revokeArm = id;
			return this.renderPop();
		}
		this.revokeArm = "";
		void this.deps.revoke(id);
	}

	// ───────── 関係図 ─────────
	private select(id: string | null) {
		this.sel = id;
		this.cardIndex = 0;
		this.more = false;
		this.draw();
		this.renderCard();
	}
	private draw() {
		const m = this.model!;
		const svg = this.svg;
		svg.innerHTML = "";
		const by = new Map(m.nodes.map((n) => [n.id, n]));
		const mk = (tag: string, a: Record<string, string | number>, p?: Element) => {
			const e = document.createElementNS(NS, tag);
			for (const k in a) e.setAttribute(k, String(a[k]));
			p?.appendChild(e);
			return e;
		};
		for (const e of m.edges) {
			const a = by.get(e.a);
			const b = by.get(e.b);
			if (!a || !b) continue;
			const my = (a.y + b.y) / 2;
			const d = `M${a.x},${a.y} C${a.x},${my} ${b.x},${my} ${b.x},${b.y}`;
			mk("path", { d, class: `mg-edge ${e.type}` }, svg);
			if (e.flow) mk("path", { d, class: "mg-edge flow" }, svg);
		}
		for (const n of m.nodes) {
			const r = n.kind === "mgr" ? 30 : n.kind === "sub" || n.kind === "fold" ? 25 : n.kind === "worker" ? 15 : 17;
			const g = mk("g", { class: `mg-node st-${n.state}${this.sel === n.id ? " sel" : ""}`, transform: `translate(${n.x},${n.y})`, "data-id": n.id }, svg);
			if (n.pending) mk("circle", { r: r + 7, class: "mg-pulse" }, g);
			if (n.kind === "job") mk("rect", { x: -r, y: -r, width: 2 * r, height: 2 * r, rx: 6, class: "mg-body" }, g);
			else mk("circle", { r, class: "mg-body" }, g);
			if (n.prog !== null) {
				const R = r + 5;
				const C = 2 * Math.PI * R;
				mk("circle", { r: R, class: "mg-ring-bg" }, g);
				mk("circle", { r: R, class: `mg-ring${n.stalled ? " dash" : ""}`, "stroke-dasharray": n.stalled ? "4 4" : C, "stroke-dashoffset": n.stalled ? 0 : C * (1 - n.prog) }, g);
			} else if (n.stalled) mk("circle", { r: r + 5, class: "mg-ring dash", "stroke-dasharray": "4 4" }, g);
			if (n.kind === "fold") mk("text", { y: 4, class: "mg-fold" }, g).textContent = n.label;
			else {
				const gl = mk("g", { transform: n.kind === "worker" ? "scale(.7)" : n.kind === "mgr" ? "scale(1.25)" : "" }, g);
				mk("path", { d: GLYPH[n.state], class: `gl${n.state === "run" ? " spin" : ""}` }, gl);
			}
			if (n.kind !== "fold") mk("text", { y: r + 17, class: "mg-lb" }, g).textContent = n.label;
			if (n.pending) {
				const b = mk("g", { transform: `translate(${r - 2},${-r + 2})` }, g);
				mk("circle", { r: 9, class: "mg-badge" }, b);
				mk("text", { y: 3.5, class: "mg-badge-t" }, b).textContent = String(n.pending);
			}
			const t = mk("title", {}, g);
			t.textContent = `${n.full}${n.prog !== null ? ` ・ 進捗 ${Math.round(n.prog * 100)}%` : ""}`;
			g.addEventListener("click", (ev) => {
				ev.stopPropagation();
				if (n.kind === "fold") {
					this.expanded = true;
					return this.update(this.input!);
				}
				this.select(this.sel === n.id ? null : n.id);
			});
		}
	}

	// ───────── ノードを押したときだけのカード ─────────
	private pendingOf(node: string): Pending[] {
		return this.model!.pending.filter((p) => p.node === node);
	}
	private renderCard() {
		const sel = this.sel;
		const n = sel ? this.model!.nodes.find((x) => x.id === sel) : undefined;
		if (!n) {
			this.card.hidden = true;
			return;
		}
		const list = this.pendingOf(n.id);
		const head = `<div class="mc-top">${glyphSvg(n.state, 22)}<span class="mc-t">${esc(n.full)}</span><button type="button" class="mc-x" data-x>×</button></div>`;
		this.card.hidden = false;
		this.card.className = `mg-card st-${n.state}`;
		const sentHere = [...this.sent].filter(([id]) => this.input!.asks.some((a) => a.id === id) || true).find(([id]) => !list.some((p) => p.ask?.id === id) && this.sentNode(id) === n.id);
		if (!list.length) {
			let body = `<div class="mc-q mute">${STATE_TEXT[n.state]}${n.prog !== null ? ` ・ 進捗 ${Math.round(n.prog * 100)}%` : ""}${n.stalled ? " ・ タスクが進んでいない" : ""}</div>`;
			if (sentHere) body = `<div class="mc-q">「${esc(sentHere[1].text)}」を送った</div><div class="mc-dots"><i class="on"></i><i class="on"></i><i class="now"></i></div>`;
			else if (n.termId) body += `<div class="mc-opts"><button type="button" class="mc-opt" data-tab="${esc(n.termId)}">タブを開く</button></div>`;
			this.card.innerHTML = head + body;
			return;
		}
		this.cardIndex = Math.min(this.cardIndex, list.length - 1);
		const p = list[this.cardIndex]!;
		const justSent = p.ask ? this.sent.get(p.ask.id) : undefined;
		const nav = list.length > 1 ? `<div class="mc-nav"><button type="button" data-nav="-1">前</button><span>${this.cardIndex + 1} / ${list.length}</span><button type="button" data-nav="1">次</button></div>` : "";
		if (justSent) {
			this.card.innerHTML = head + `<div class="mc-q">「${esc(justSent.text)}」を送った</div><div class="mc-dots"><i class="on"></i><i class="now"></i><i></i></div>${nav}`;
			return;
		}
		const opts = p.options.map((o, i) => `<button type="button" class="mc-opt${o.recommended ? " rec" : ""}" data-opt="${i}">${esc(o.label)}${o.recommended ? " ★" : ""}</button>`).join("");
		this.card.innerHTML =
			head +
			`<div class="mc-q">${esc(p.title)}</div>` +
			(p.kind === "term" ? `<div class="mc-opts"><button type="button" class="mc-opt" data-tab="${esc(n.termId ?? "")}">タブを開く</button></div>` : `${opts ? `<div class="mc-opts">${opts}</div>` : ""}${p.free ? '<div class="mc-free"><input data-free placeholder="自由に答える"><button type="button" data-send>送信</button></div>' : ""}`) +
			`<button type="button" class="mc-more" data-more>詳しく</button><div class="mc-detail${this.more ? " show" : ""}">${esc(p.detail)}${p.ask?.inferred ? "\n（書き忘れを自動で拾った問い）" : ""}</div>${nav}`;
	}
	private sentNode(askId: string): string | undefined {
		return this.model!.pending.find((p) => p.ask?.id === askId)?.node ?? this.lastSentNode.get(askId);
	}
	private lastSentNode = new Map<string, string>();

	private onCard(t: HTMLElement) {
		if (t.closest("[data-x]")) return this.select(null);
		const nav = t.closest<HTMLElement>("[data-nav]");
		if (nav) {
			const len = this.pendingOf(this.sel!).length;
			this.cardIndex = (this.cardIndex + Number(nav.dataset["nav"]) + len) % len;
			return this.renderCard();
		}
		if (t.closest("[data-more]")) {
			this.more = !this.more;
			return this.card.querySelector(".mc-detail")?.classList.toggle("show", this.more) ?? undefined;
		}
		const tab = t.closest<HTMLElement>("[data-tab]");
		if (tab?.dataset["tab"]) return this.deps.openTab(tab.dataset["tab"]);
		const p = this.pendingOf(this.sel!)[this.cardIndex];
		if (!p) return;
		const o = t.closest<HTMLElement>("[data-opt]");
		if (o) return void this.submit(p, p.options[Number(o.dataset["opt"])]!.label);
		if (t.closest("[data-send]")) {
			const inp = this.card.querySelector<HTMLInputElement>("[data-free]");
			if (inp) this.answerFree(inp);
		}
	}
	private answerFree(inp: HTMLInputElement) {
		const p = this.pendingOf(this.sel!)[this.cardIndex];
		if (p && inp.value.trim()) void this.submit(p, inp.value.trim());
	}
	private async submit(p: Pending, text: string) {
		if (!p.ask) return;
		const ok = await this.deps.answer(p.ask.id, text, this.model!.nodes.find((n) => n.id === p.node)?.termId);
		if (!ok) return;
		this.sent.set(p.ask.id, { text, at: Date.now() });
		this.lastSentNode.set(p.ask.id, p.node);
		this.renderCard();
	}
}
