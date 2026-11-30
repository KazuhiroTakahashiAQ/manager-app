import Electrobun, { Electroview } from "electrobun/view";
import { marked } from "marked";
import DOMPurify from "dompurify";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { initDrop } from "./drop";
import { FileTab } from "./file-tab";
import { registerPathLinks } from "./term-links";
import { nextMode, type Mode } from "./mode-cycle";
import { MgrGui } from "./mgr-gui";
import type { ApprovalEntry } from "./mgr-gui-model";
import { PeopleTab } from "./people-tab";
import { PEOPLE_LABEL, PEOPLE_TAB } from "./people-view";
import { AGENT_EFFORTS, AGENT_MODELS } from "../shared/agent-options";
import { CARD_IDS, addCardAt, pickDrop, type Drop, isTermCardId, parseTermCards, termCardId, termIdOf, autoRowHeightFolded, clearHeight, isMdId, mdId, mdPathOf, parseMdCards, removeCard, collapseTo1, contentBottom, parseHeights, parseLayout, parseRatios, pruneHeights, pruneRatios, ratioOf, rowKey, serializeLayout, type Heights, type Ratios } from "./board-layout";
import { handleHtml, heightHandleHtml, initBoardResize, rowTemplate } from "./board-resize";
import { initBoardDnd } from "./board-dnd";
import { assignLanes, deltaMinutes, dragRange, fmtHm, minutesFromPointer, moveRange, optionsWith, pctOfDay, rangeLabel, resizeEnd, suggestBlocks, toMin as tbMin, validate as tbValidate, type TimeBlock } from "../shared/timeblock";
import { laneColumns } from "./timeline-fit";
import { hide as hideSug, parsePrefs, prune as pruneSug, restore as restoreSug, serializePrefs, visibleSuggestions, type SuggestPrefs } from "../shared/sugghide";
import { buildLink, filterCandidates, headingIndex, noteCandidates, noteHue, parseLink, pushRecent, validateLink } from "../shared/notelink";
import { linesGradient, lineLevel, anchoredScrollTop, DEFAULT_HOUR_PX, fitHourPx, gestureFactor, wheelFactor, zoomHourPx, hlen, hoursFromScroll, hy, scrollTopFor, VIEW_FROM, VIEW_HOURS } from "./timeline-fit";
import { activityJump, eventJump, jumpLabel, workerJump, type Jump } from "./timeline-jump";
import { placePopup, splitPop } from "./timeline-pop";
import { canNext, canPrev, earliestDay, hasPlanRange, isLiveDay, shiftDay } from "./timeline-day";
import { buildRunBars, fmtDur, popRows, parseVis, RUN_CATS, runColor, serializeVis, visibleAgents, visibleBars, type RunCat, type RunsVis } from "./timeline-runs";
import { IDEAS_LABEL, IDEAS_TAB } from "./ideas-view";
import { IdeasTab } from "./ideas-tab";
import { childLabel, clampNameW, NAME_W_KEY, parseNameW } from "./wbs-name";
import { descendantCounts,hiddenFlags, parseCollapsed, serializeCollapsed, type FoldRow } from "./wbs-fold";
import { isRunActive, noteBusy, parseBusyAt, parseRunFold, reconcileRunFold, serializeBusyAt, serializeRunFold, setRunOpen } from "./runs-fold";
import { linePosition, lineSvg, ownLinePosition, progressRatio, rolledUpPosition, type PosNode, type Pt } from "./wbs-progress";
import { runKindClass } from "./seg";
import { colorTerms, indentPx, termForTask } from "./wbs-tab";
import { assignSlots, fixedColor, slotColor } from "./tab-color";
import { VTABS_DEFAULT, WAIT_LABEL, clampVtabsW, parseVtabsW, tipPosition, vtabsWFromPointer } from "./vtabs";
import { MIN_SIZE, clampRatio, gridFlex, ratioFromPointer } from "./layout";
import { isEditableMd } from "../shared/mdedit";
import { askTermId } from "../shared/ask";
import type { Ask } from "../shared/ask";
import { absDocPath, docLabel, dynamicDocTabs, isMdTabPath } from "./doc-tabs";
import { SHEET_LABEL, SHEET_TAB, type SheetState, sheetHtml, sheetZoomMessage, sheetZoomStep, shouldRefreshSheet } from "./sheet-tab";
import { RELOAD_KEY, decodeReloadState, encodeReloadState, pickTerm } from "./reload-state";
import type { ActivitySpan, Doc, Item, LinkInfo, LookaheadTask, ManagerRPC, TermInfo, VaultState, WorkerInfo } from "../shared/types";

// ───────── RPC ─────────

const rpc = Electroview.defineRPC<ManagerRPC>({
	maxRequestTime: 15000,
	handlers: {
		requests: {},
		messages: {
			termData: ({ id, data }) => onTermData(id, data),
			shellData: ({ id, data }) => shellTvs.get(id)?.term.write(data),
			termsChanged: (list) => onTerms(list),
			asksChanged: (list) => {
				asks = list;
				renderTabs();
				if (askPop) renderAskPop();
			},
			workersChanged: (list) => {
				workers = list;
				renderTabs();
				renderBoard();
			},
			linksChanged: (map) => {
				links = map;
				renderBoard();
			},
			handoff: ({ id, title, from, focus }) => {
				// 引き継ぎは静かに届ける（人は mgr の画面に専念する。タブは前に出さない）。知らせは toast と GUI の辺の動き
				handoffFlow[id] = Date.now();
				refreshGui();
				if (focus) return toast(`「${title}」の sub mgr に渡した`);
				toast(`${from} から「${title}」に届いた`, () => void showTerm(id));
			},
			nudged: ({ summary }) => {
				toast(`mgr が話しかける: ${summary}`, () => void showTerm("main"));
			},
			stateChanged: ({ paths }) => onStateChanged(paths),
			notice: ({ text, action }) => {
				toast(text, action ? () => void api.openExternal({ url: action.url }) : undefined, { label: action?.label, sticky: true });
			},
			toast: ({ text }) => toast(text),
		},
	},
});
const electrobun = new Electrobun.Electroview({ rpc });
const api = electrobun.rpc!.request;
const post = electrobun.rpc!.send;

// ───────── DOM ─────────

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const dateEl = $("date");
const factsEl = $("facts");
const boardEl = $("board");
const readerEl = $("reader");
const readerPath = $("reader-path");
const readerScroll = $("reader-scroll");
const propsEl = $("props");
const docEl = $("doc");
const tabsEl = $("tabs");
const wstripEl = $("wstrip");
const stackEl = $("stack");
const modesEl = $("modes");
const footEl = $("dock-foot");
const pinBtn = $<HTMLButtonElement>("pin");
const toastEl = $("toast");

// ───────── 画面ごとの好み（localStorage。使えなくても動く） ─────────

function load(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}
function store(key: string, value: string) {
	try {
		localStorage.setItem(key, value);
	} catch {
		// 保存できなくても続ける
	}
}

const TERM_FONT = '"JetBrainsMono Nerd Font Mono", "JetBrainsMono Nerd Font", "JetBrains Mono", "SF Mono", Menlo, "Hiragino Sans", monospace';
const DEFAULT_FONT_SIZE = 11;
let termFontSize = Number(load("termFontSize")) || DEFAULT_FONT_SIZE;

// ───────── 状態 ─────────

let state: VaultState | null = null;
let terms: TermInfo[] = [];
/** 人への構造化した問い（open）。縦タブの「!」と回答ポップに出す */
let asks: Ask[] = [];
let askPop: { termId: string; index: number } | null = null;
/** ターミナル id → handoff を届けた時刻（mgr GUI の辺に点を流す） */
const handoffFlow: Record<string, number> = {};
let currentId = "main";
let current: Doc | null = null;
let briefDoc: Doc | null = null;

const esc = (s: string) =>
	s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function md(text: string): string {
	const pre = text
		.replace(/!\[\[([^\]]+)\]\]/g, (_m, t: string) => `<span class="embed">埋め込み: ${esc(t)}</span>`)
		.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, t: string, alias?: string) => {
			const label = alias ?? t.split("/").pop()!.replace(/#.*/, "");
			return `<a href="#" data-wiki="${esc(t)}">${esc(label)}</a>`;
		});
	const html = marked.parse(pre, { gfm: true, breaks: true, async: false }) as string;
	return DOMPurify.sanitize(html);
}

// ───────── タスクの読み方（WBS と準備） ─────────

const fm = (it: Item, k: string) => it.fm[k] ?? "";
const titleOf = (it: Item) => it.name.replace(/^\d{4}-\d{2}-\d{2}-\d{4}-/, "");
const CLOSED = ["done", "dropped"];
const isOpenTask = (t: Item) => !CLOSED.includes(fm(t, "status"));
const isOpenMsg = (m: Item) => ["未読", "対応中"].includes(fm(m, "status"));
const prioRank = (p: string) => (p === "高" ? 0 : p === "中" ? 1 : 2);
const parentOf = (t: Item) => fm(t, "parent").replace(/^\[\[|\]\]$/g, "").replace(/\.md$/, "").split("/").pop() ?? "";
const md5 = (d: string) => (d ? d.slice(5).replace("-", "/") : "");

type Ready = "未定義" | "定義中" | "着手可";

/** 完了条件・手順・期限のうち、まだないもの */
function missing(t: Item): string[] {
	const out: string[] = [];
	if (!t.prep?.goal) out.push("完了条件");
	if (!t.prep?.steps) out.push("手順");
	if (!fm(t, "due")) out.push("期限");
	return out;
}

/** ready は manager が書く。空なら本文から推す */
function readiness(t: Item): Ready {
	const r = fm(t, "ready");
	if (r === "未定義" || r === "定義中" || r === "着手可") return r;
	const m = missing(t).length;
	return m === 0 ? "着手可" : m === 3 ? "未定義" : "定義中";
}

/** 準備（完了条件・手順・期限を決め切る）の期限。prep_due がなければ 着手日の前営業日、なければ期限の 3 営業日前 */
function prepDue(t: Item): string {
	if (fm(t, "prep_due")) return fm(t, "prep_due");
	if (fm(t, "start")) return backBiz(fm(t, "start"), 1);
	if (fm(t, "due")) return backBiz(fm(t, "due"), 3);
	return "";
}

function byDue(a: Item, b: Item) {
	return (fm(a, "due") || "9999").localeCompare(fm(b, "due") || "9999") || prioRank(fm(a, "priority")) - prioRank(fm(b, "priority"));
}

// ───────── 盤面 ─────────

/** カードの並び（行 × 最大 2 列のグリッド。localStorage の boardLayout。つかんで動かすのは board-dnd.ts） */
const NARROW_PX = 900;
let boardMd: string[] = parseMdCards(load("boardLayout")); // ドロップで開いている md のカード（絶対パス）
let boardTerms: string[] = parseTermCards(load("boardLayout")); // ドロップで開いているターミナルの読み取りミラーカード（ターミナル id）
const layoutIds = (): string[] => [...CARD_IDS, ...boardMd.map(mdId), ...boardTerms.map(termCardId)];
let boardLayout = parseLayout(load("boardLayout"), layoutIds());
let boardRatios: Ratios = parseRatios(load("boardLayout"), boardLayout);
let boardHeights: Heights = parseHeights(load("boardLayout"), boardLayout);
const saveBoard = () => store("boardLayout", serializeLayout(boardLayout, boardRatios, boardHeights, boardMd, boardTerms));
let boardNarrow = false;
let boardDragging = false;
let boardRenderPending = false;
initBoardDnd({
	root: boardEl,
	layout: () => boardLayout,
	enabled: () => !boardNarrow,
	commit: (next) => {
		boardLayout = next;
		boardRatios = pruneRatios(boardRatios, next); // 組み合わせが変わった行の比・高さは捨てる
		boardHeights = pruneHeights(boardHeights, next);
		saveBoard();
	},
	onState: (d) => {
		boardDragging = d;
		if (!d) renderBoard(); // 離した・取り消した直後は、保存した並びで必ず描き直す
	},
});
initBoardResize({
	root: boardEl,
	enabled: () => !boardNarrow,
	commit: (key, ratio) => {
		boardRatios = pruneRatios({ ...boardRatios, [key]: ratio }, boardLayout);
		saveBoard();
	},
	commitHeight: (key, height) => {
		const next = { ...boardHeights };
		if (height === null) delete next[key];
		else next[key] = height;
		boardHeights = pruneHeights(next, boardLayout);
		saveBoard();
		renderBoard(); // ダブルクリックで自動に戻したとき、すぐ反映する
	},
	onState: (d) => {
		boardDragging = d;
		if (!d) renderBoard();
	},
});
// 幅が 900px を境に変わったら、1 列表示 ⇄ 保存した列に切り替える
new ResizeObserver(() => {
	const narrow = boardEl.clientWidth > 0 && boardEl.clientWidth < NARROW_PX;
	if (narrow !== boardNarrow && state) renderBoard();
}).observe(boardEl);

/**
 * 高さ未固定の 2 枚行は、初期の高さを内容の低い方に合わせ、高い方はカード内スクロールにする（autoRowHeight）。
 * 内容高はカード直下の要素の下端から測る（行の高さに引き伸ばされた section の scrollHeight は使えない）。
 * 開閉・追加で内容が変わったら ResizeObserver で測り直す。カード直下の要素の大きさは行の高さに影響されないのでループしない。
 */
const autoRO = new ResizeObserver(() => requestAnimationFrame(() => (syncAutoHeights(), fitTimelines())));
function rawContentHeight(sec: HTMLElement): number {
	// 折りたたんだカードの本体は display:none（高さ 0）。数えないと下端が壊れ、開閉後の行の高さが狂う
	const bottom = contentBottom([...sec.children].map((ch) => ({ top: (ch as HTMLElement).offsetTop, height: (ch as HTMLElement).offsetHeight })));
	return (bottom || sec.offsetTop) - sec.offsetTop + parseFloat(getComputedStyle(sec).paddingBottom || "0");
}
/** 自動の高さを決める内容高。タイムラインは縮尺に左右されないよう既定の縮尺ぶんで数える（縮尺を合わせても行の高さが動かない） */
function contentHeight(sec: HTMLElement): number {
	const w = sec.querySelector<HTMLElement>(".tlw");
	const raw = rawContentHeight(sec);
	return w && w.offsetHeight > 0 ? raw - w.offsetHeight + VIEW_HOURS * HOUR_PX : raw; // たたまれていれば（高さ 0）そのまま
}
/** 高さが決まっている行（固定または自動で縮めた行）のタイムラインは、カードに収まる縮尺にする。下限を割ればカード内スクロール */
const fitRO = new ResizeObserver(() => requestAnimationFrame(fitTimelines));
/** ピンチで手動拡縮した縮尺（px/時）。null は自動。カードの高さが変わる（固定・自動の行で）まで保つ */
let tlManualPx: number | null = null;
let tlManualAvail = 0;
function fitTimelines() {
	for (const w of boardEl.querySelectorAll<HTMLElement>(".tlw")) {
		const wrap = w.parentElement!;
		const sec = w.closest<HTMLElement>("section");
		const row = sec?.parentElement;
		if (w.offsetHeight === 0) continue; // 折りたたまれている間は縮尺を触らない
		const sized = !!sec && !!row?.matches(".bfix, .bauto");
		const avail = sec ? sec.clientHeight - (rawContentHeight(sec) - w.offsetHeight) : 0;
		// カードの高さが変わったら手動の拡縮は破棄して、高さに収める自動に戻す
		if (tlManualPx !== null && sized && Math.abs(sec!.clientHeight - tlManualAvail) > 2) tlManualPx = null;
		if (tlManualPx !== null) {
			// 手動: 縮尺は固定。枠の高さは（行の高さが決まっていれば空き高さ、そうでなければ既定の縮尺ぶん）で動かさず、中をスクロールする
			wrap.style.setProperty("--hpx", `${tlManualPx}px`);
			wrap.style.setProperty("--tlh", `${sized ? Math.max(avail, 60) : VIEW_HOURS * HOUR_PX}px`);
		} else if (!sized) {
			wrap.style.removeProperty("--hpx");
			wrap.style.removeProperty("--tlh");
		} else {
			// 基本の表示範囲（15 時間）をカードの高さに収める
			wrap.style.removeProperty("--tlh");
			wrap.style.setProperty("--hpx", `${fitHourPx(avail, VIEW_HOURS).px}px`);
		}
		if (sized) fitObserved.has(sec!) || (fitObserved.add(sec!), fitRO.observe(sec!));
		// スクロール位置は時刻で覚えていて、縮尺が変わっても・描き直しても同じ時刻を先頭に戻す
		w.scrollTop = scrollTopFor(tlScrollH, hourPx(w));
		wrap.style.setProperty("--tl-lines", linesGradient(lineLevel(hourPx(w)))); // 縮尺に応じて目盛り線の細かさを変える（1 枚の背景）
	}
}
/** ピンチ（wheel の ctrlKey / gesturechange）でタイムラインの 1 時間の間隔を拡縮する。カーソル位置の時刻は動かさない */
function zoomTimeline(w: HTMLElement, factor: number, clientY: number) {
	const wrap = w.parentElement!;
	const old = hourPx(w);
	const next = zoomHourPx(old, factor);
	if (next === old) return;
	const sec = w.closest<HTMLElement>("section");
	if (tlManualPx === null) tlManualAvail = sec?.clientHeight ?? 0;
	tlManualPx = next;
	// clientY は矩形（zoom 後）の座標、scrollTop・縮尺は zoom 前の CSS px。単位をそろえてから計算する
	const rect = w.getBoundingClientRect();
	const unit = rect.height > 0 ? w.offsetHeight / rect.height : 1;
	const top = anchoredScrollTop(w.scrollTop, (clientY - rect.top) * unit, old, next);
	wrap.style.setProperty("--hpx", `${next}px`);
	if (!wrap.style.getPropertyValue("--tlh")) wrap.style.setProperty("--tlh", `${w.offsetHeight}px`); // 拡縮で枠（カード）の高さを変えない
	w.scrollTop = top;
	wrap.style.setProperty("--tl-lines", linesGradient(lineLevel(next)));
	tlScrollH = hoursFromScroll(w.scrollTop, next);
}
boardEl.addEventListener(
	"wheel",
	(e) => {
		const w = (e.target as HTMLElement).closest<HTMLElement>(".tlw");
		if (!w || !e.ctrlKey) return;
		e.preventDefault(); // ページ全体のズームを止める
		zoomTimeline(w, wheelFactor(e.deltaY), e.clientY);
	},
	{ passive: false },
);
// Safari 系のピンチ（gesturestart / gesturechange。scale は開始からの累積）
let gestureScale = 1;
const gestureTarget = (e: Event) => (e.target as HTMLElement).closest?.<HTMLElement>(".tlw") ?? null;
boardEl.addEventListener("gesturestart", (e) => {
	if (!gestureTarget(e)) return;
	e.preventDefault();
	gestureScale = 1;
});
boardEl.addEventListener("gesturechange", (e) => {
	const w = gestureTarget(e);
	if (!w) return;
	e.preventDefault();
	const g = e as unknown as { scale: number; clientY?: number };
	zoomTimeline(w, gestureFactor(g.scale, gestureScale), g.clientY ?? w.getBoundingClientRect().top + w.clientHeight / 2);
	gestureScale = g.scale;
});
/** 今の縮尺（px/時） */
const hourPx = (w: HTMLElement): number => (w.querySelector<HTMLElement>(".tl")?.offsetHeight ?? 0) / 24;
/** タイムラインの先頭の時刻（0:00 からの時間数）。初期は 6:00。表示日を変えたら 6:00 に戻す */
let tlScrollH = VIEW_FROM;
boardEl.addEventListener(
	"scroll",
	(e) => {
		const w = e.target as HTMLElement;
		if (w.classList?.contains("tlw")) tlScrollH = hoursFromScroll(w.scrollTop, hourPx(w));
	},
	true,
);
const fitObserved = new WeakSet<Element>();
const autoObserved = new WeakSet<Element>();
/** 開閉など描き直さずに内容高が変わったあと、行の自動高さと縮尺を次のフレームで測り直す（結果は冪等なのでループしない） */
const resyncBoard = () => requestAnimationFrame(() => (syncAutoHeights(), fitTimelines()));
function syncAutoHeights() {
	for (const row of boardEl.querySelectorAll<HTMLElement>(".brow.n2:not(.bfix)")) {
		const secs = [...row.querySelectorAll<HTMLElement>(":scope > section")];
		const h = secs.length === 2 ? autoRowHeightFolded(secs.map((s) => ({ h: contentHeight(s), folded: s.classList.contains("folded") }))) : null;
		row.classList.toggle("bauto", h !== null);
		row.style.height = h === null ? "" : `${h}px`;
		for (const s of secs) for (const ch of s.children) autoObserved.has(ch) || (autoObserved.add(ch), autoRO.observe(ch));
	}
}

// ───────── ターミナルの読み取りミラーカード（ターミナルのタブをドロップで追加。入力なし・直近の出力だけ・クリックで本タブへ） ─────────
// pty と同じ大きさ（cols × rows）の xterm に出力の控えを流し込み、下の十数行だけを見せる（カーソル移動を含む出力でも崩れない）。
// ミラーは入力を受けず、pty を起動も大きさの変更もしない。盤面は描き直されるので、xterm の要素は残して差し込み直す。
type Mirror = { term: Terminal; el: HTMLElement; cols: number; rows: number; missing: boolean };
const mirrors = new Map<string, Mirror>();
const mirrorLoading = new Set<string>();
const MIRROR_VISIBLE_ROWS = 14;
async function mirrorLoad(id: string) {
	if (mirrorLoading.has(id)) return;
	mirrorLoading.add(id);
	try {
		const r = await api.termMirror({ id });
		let changed = false;
		let m = mirrors.get(id);
		if (m && (m.cols !== r.cols || m.rows !== r.rows || !r.found)) {
			m.term.dispose();
			m.el.remove();
			m = undefined;
			mirrors.delete(id);
			changed = true;
		}
		if (!r.found) {
			mirrors.set(id, { term: new Terminal({ cols: 20, rows: 2 }), el: document.createElement("div"), cols: 0, rows: 0, missing: true });
			changed = true;
		} else if (!m) {
			changed = true;
			const el = document.createElement("div");
			el.className = "tmirror-term";
			const term = new Terminal({ cols: r.cols, rows: r.rows, fontFamily: TERM_FONT, fontSize: 10, lineHeight: 1.15, theme: THEME, allowProposedApi: true, scrollback: 0, disableStdin: true, cursorBlink: false });
			term.open(el);
			term.write(r.buffer);
			mirrors.set(id, { term, el, cols: r.cols, rows: r.rows, missing: false });
		}
		if (changed) renderBoard();
	} catch {
		// 次の更新で再試行
	} finally {
		mirrorLoading.delete(id);
	}
}
function termCardHtml(id: string): string {
	const t = terms.find((x) => x.id === id);
	const m = mirrors.get(id);
	if (!m) void mirrorLoad(id);
	const name = t ? (t.kind === "task" ? t.title : ROLE[t.kind]) : id;
	const cid = termCardId(id);
	const body = !m ? '<p class="none">読み込み中…</p>' : m.missing || !t ? '<p class="none">見つからない（セッションが閉じられた）。× で閉じられる</p>' : `<div class="tmirror" data-tm="${esc(id)}" title="クリックで本タブへ"></div>`;
	return `<section class="lowcard tmcard ${foldCls(cid)}" data-key="${esc(cid)}"><h2 data-fold="${esc(cid)}" title="${esc(id)}">${esc(name)}<span class="note">読み取り専用</span><button class="link" type="button" data-tmopen="${esc(id)}">本タブで開く</button><button class="link" type="button" data-tmclose="${esc(id)}" title="閉じる">×</button></h2><div class="fold-body">${body}</div></section>`;
}
/** 盤面を描き直したあと、xterm の要素を新しいカードに差し込む */
function mountMirrors() {
	for (const host of boardEl.querySelectorAll<HTMLElement>(".tmirror[data-tm]")) {
		const m = mirrors.get(host.dataset["tm"]!);
		if (m && !m.missing) host.appendChild(m.el);
	}
}
// 大きさが変わっている・閉じられたかもしれないので、30 秒ごとと前面に戻ったときに読み直す
const mirrorRefresh = () => boardTerms.forEach((id) => void mirrorLoad(id));
setInterval(() => !boardDragging && mirrorRefresh(), 30_000);
window.addEventListener("focus", mirrorRefresh);
function dropTerm(id: string, x: number, y: number) {
	const boxes = [...boardEl.querySelectorAll<HTMLElement>(".brow")]
		.map((r) => {
			const b = r.getBoundingClientRect();
			return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, n: [...r.children].filter((el) => el.matches("section[data-key]")).length };
		})
		.filter((b) => b.n > 0);
	const to: Drop = boardNarrow ? { kind: "new", at: 9999 } : pickDrop(boxes, x, y);
	if (!boardTerms.includes(id)) boardTerms.push(id);
	boardLayout = addCardAt(boardLayout, termCardId(id), to);
	boardRatios = pruneRatios(boardRatios, boardLayout);
	boardHeights = pruneHeights(boardHeights, boardLayout);
	saveBoard();
	renderBoard();
}
boardEl.addEventListener("click", (e) => {
	const t = e.target as HTMLElement;
	const close = t.closest<HTMLElement>("[data-tmclose]");
	if (close) {
		const id = close.dataset["tmclose"]!;
		boardTerms = boardTerms.filter((x) => x !== id);
		boardLayout = removeCard(boardLayout, termCardId(id));
		const m = mirrors.get(id);
		m?.term.dispose();
		m?.el.remove();
		mirrors.delete(id);
		boardRatios = pruneRatios(boardRatios, boardLayout);
		boardHeights = pruneHeights(boardHeights, boardLayout);
		saveBoard();
		return renderBoard();
	}
	const open = t.closest<HTMLElement>("[data-tmopen], .tmirror[data-tm]");
	if (open) void showTerm(open.dataset["tmopen"] ?? open.dataset["tm"]!);
});
// ターミナルのタブをダッシュボードへドラッグできるように
tabsEl.addEventListener("dragstart", (e) => {
	const b = (e.target as HTMLElement).closest<HTMLElement>(".tab[data-term]");
	if (!b || !e.dataTransfer) return;
	e.dataTransfer.setData("application/x-manager-term", b.dataset["term"]!);
	e.dataTransfer.setData("text/plain", `term:${b.dataset["term"]!}`);
	e.dataTransfer.effectAllowed = "copy";
});

// ───────── md ファイルのカード（ドロップで追加。読み取り専用。表示は既存の md()、リンクは既存の流儀） ─────────

type MdEntry = { missing: boolean; body: string; fm: Record<string, string>; mtime: number };
const mdCache = new Map<string, MdEntry>();
const mdLoading = new Set<string>();
async function mdLoad(path: string) {
	if (mdLoading.has(path)) return;
	mdLoading.add(path);
	try {
		const d = await api.readDoc({ path });
		const next: MdEntry = d ? { missing: false, body: d.body, fm: d.fm, mtime: d.mtime } : { missing: true, body: "", fm: {}, mtime: 0 };
		const prev = mdCache.get(path);
		mdCache.set(path, next);
		if (!prev || prev.mtime !== next.mtime || prev.missing !== next.missing) renderBoard();
	} catch {
		if (!mdCache.has(path)) mdCache.set(path, { missing: true, body: "", fm: {}, mtime: 0 });
	} finally {
		mdLoading.delete(path);
	}
}
// ファイルが更新されたら追従する（30 秒ごと・前面に戻ったとき）
const mdRefresh = () => boardMd.forEach((p) => !mdEdit.has(p) && void mdLoad(p));
setInterval(() => !boardDragging && mdRefresh(), 30_000);
window.addEventListener("focus", mdRefresh);

/** md カードの編集中の状態（編集モードのときだけある）。text は textarea の中身、mtime は読み込み時のディスクの更新時刻 */
const mdEdit = new Map<string, { text: string; mtime: number; orig: string }>();
let mdFocus = false; // textarea にフォーカスがある間は盤面を描き直さない
const mdVaultRoot = () => (state ? state.managerDir.replace(/\/[^/]+$/, "") : "");
async function mdStartEdit(path: string) {
	const r = await api.readMdRaw({ path });
	if (!r.ok) return toast(`編集できない: ${r.error ?? path}`);
	mdEdit.set(path, { text: r.text, mtime: r.mtime, orig: r.text });
	renderBoard();
	boardEl.querySelector<HTMLTextAreaElement>(`textarea[data-mdta="${CSS.escape(path)}"]`)?.focus();
}
async function mdSave(path: string) {
	const e = mdEdit.get(path);
	if (!e) return;
	const r = await api.saveMd({ path, text: e.text, mtime: e.mtime });
	if (r.ok) {
		mdEdit.delete(path);
		mdCache.delete(path);
		mdFocus = false;
		toast("保存した");
		renderBoard();
	} else toast(r.conflict ? `保存しなかった: ${r.error}。「取消」で閉じて読み直してください` : `保存できなかった: ${r.error ?? ""}`);
}
function mdCancel(path: string) {
	const e = mdEdit.get(path);
	if (e && e.text !== e.orig && !confirm("編集中の内容を捨てますか？")) return;
	mdEdit.delete(path);
	mdFocus = false;
	renderBoard();
}

function mdCardHtml(path: string): string {
	const id = mdId(path);
	const c = mdCache.get(path);
	if (!c) void mdLoad(path);
	const name = path.split("/").pop()!.replace(/\.md$/i, "");
	const fmKeys = c ? Object.entries(c.fm).filter(([, v]) => v !== "") : [];
	const ed = mdEdit.get(path);
	const body = ed
		? `<textarea class="mdta" data-mdta="${esc(path)}" spellcheck="false">${esc(ed.text)}</textarea><div class="mdedit-bar"><button class="b p" type="button" data-mdsave="${esc(path)}">保存（⌘S）</button><button class="b" type="button" data-mdcancel="${esc(path)}">取消</button><span class="hint">保存前にディスクが変わっていないか確認する。変わっていれば上書きしない</span></div>`
		: !c
		? '<p class="none">読み込み中…</p>'
		: c.missing
			? `<p class="none">見つからない（${esc(path)}）。右上の × で閉じられる</p>`
			: `${fmKeys.length ? `<details class="mdfm"><summary>frontmatter</summary><pre>${esc(fmKeys.map(([k, v]) => `${k}: ${v}`).join("\n"))}</pre></details>` : ""}<div class="md">${md(c.body)}</div>`;
	return `<section class="lowcard mdcard ${foldCls(id)}" data-key="${esc(id)}"><h2 data-fold="${esc(id)}" title="${esc(path)}">${esc(name)}${isEditableMd(mdVaultRoot(), path) && !ed ? `<button class="link" type="button" data-mdedit="${esc(path)}" title="編集モード（保存は ⌘S）">編集</button>` : ""}<button class="link" type="button" data-mdopen="${esc(path)}">タブで開く</button><button class="link" type="button" data-mdclose="${esc(path)}" title="閉じる">×</button></h2><div class="fold-body mdbody">${body}</div></section>`;
}

/** ダッシュボードに md が落とされた。ドロップ位置は既存の pickDrop（行の中ほど = 左右、縁・行間 = 新しい行）。同じファイルは 1 枚で、再ドロップは位置を変える */
function dropMd(paths: string[], x: number, y: number) {
	const boxes = [...boardEl.querySelectorAll<HTMLElement>(".brow")]
		.map((r) => {
			const b = r.getBoundingClientRect();
			return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, n: [...r.children].filter((el) => el.matches("section[data-key]")).length };
		})
		.filter((b) => b.n > 0);
	let to: Drop = boardNarrow ? { kind: "new", at: 9999 } : pickDrop(boxes, x, y);
	for (const p of paths) {
		if (!boardMd.includes(p)) boardMd.push(p);
		boardLayout = addCardAt(boardLayout, mdId(p), to);
		to = { kind: "new", at: (to.kind === "join" ? to.row + 1 : to.at) + 1 };
	}
	boardRatios = pruneRatios(boardRatios, boardLayout);
	boardHeights = pruneHeights(boardHeights, boardLayout);
	saveBoard();
	renderBoard();
	for (const p of paths) boardEl.querySelector(`section[data-key="${CSS.escape(mdId(p))}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
}
boardEl.addEventListener("click", (e) => {
	const t = e.target as HTMLElement;
	const close = t.closest<HTMLElement>("[data-mdclose]");
	if (close) {
		const p = close.dataset["mdclose"]!;
		boardMd = boardMd.filter((x) => x !== p);
		boardLayout = removeCard(boardLayout, mdId(p));
		mdCache.delete(p);
		boardRatios = pruneRatios(boardRatios, boardLayout);
		boardHeights = pruneHeights(boardHeights, boardLayout);
		saveBoard();
		renderBoard();
		return;
	}
	const open = t.closest<HTMLElement>("[data-mdopen]");
	if (open) void openDoc(open.dataset["mdopen"]!);
	const ed = t.closest<HTMLElement>("[data-mdedit]");
	if (ed) void mdStartEdit(ed.dataset["mdedit"]!);
	const sv = t.closest<HTMLElement>("[data-mdsave]");
	if (sv) void mdSave(sv.dataset["mdsave"]!);
	const cn = t.closest<HTMLElement>("[data-mdcancel]");
	if (cn) mdCancel(cn.dataset["mdcancel"]!);
});

boardEl.addEventListener("input", (e) => {
	const ta = e.target as HTMLTextAreaElement;
	const p = ta.dataset?.["mdta"];
	const st = p ? mdEdit.get(p) : undefined;
	if (st) st.text = ta.value;
});
boardEl.addEventListener("focusin", (e) => {
	if ((e.target as HTMLElement).dataset?.["mdta"]) mdFocus = true;
});
boardEl.addEventListener("focusout", (e) => {
	if (!(e.target as HTMLElement).dataset?.["mdta"]) return;
	mdFocus = false;
	if (boardRenderPending) renderBoard();
});
boardEl.addEventListener("keydown", (e) => {
	const ta = e.target as HTMLTextAreaElement;
	const p = ta.dataset?.["mdta"];
	if (!p) return;
	if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
		e.preventDefault();
		e.stopPropagation();
		void mdSave(p);
	} else if (e.key === "Escape") {
		e.stopPropagation();
		mdCancel(p);
	}
});

function renderBoard() {
	if (!state) return;
	const s = state;
	dateEl.textContent = new Date(`${s.today}T00:00`).toLocaleDateString("ja-JP", { month: "long", day: "numeric", weekday: "short" });

	const open = s.tasks.filter(isOpenTask);
	const doing = open.filter((t) => fm(t, "status") === "doing");
	const notReady = open.filter((t) => fm(t, "status") !== "waiting" && readiness(t) !== "着手可");
	const facts = [`進行中 ${doing.length}/3`, `準備中 ${notReady.length}`];
	if (s.inboxCount) facts.push(`inbox ${s.inboxCount}`);
	factsEl.textContent = facts.join("　");

	if (boardDragging || mdFocus) {
		boardRenderPending = true;
		return;
	}
	boardRenderPending = false;
	const low = lowerHtml(s);
	const cards: Record<string, string> = { selfmgr: selfHtml(s), gantt: ganttHtml(s), brief: low.brief, runs: runsHtml(s), running: low.running, agents: agentsHtml(s) };
	for (const p of boardMd) cards[mdId(p)] = mdCardHtml(p);
	for (const id of boardTerms) cards[termCardId(id)] = termCardHtml(id);
	boardNarrow = boardEl.clientWidth > 0 && boardEl.clientWidth < NARROW_PX;
	const rows = boardNarrow ? collapseTo1(boardLayout) : boardLayout;
	boardEl.innerHTML = `<div class="bcols">${rows.map((r) => {
		const two = r.length === 2 && !boardNarrow;
		const ratio = ratioOf(r, boardRatios);
		const h = boardHeights[rowKey(r)];
		const st = [two ? `grid-template-columns:${rowTemplate(ratio)}` : "", h ? `height:${h}px` : ""].filter(Boolean).join(";");
		return `<div class="brow n${r.length}${h ? " bfix" : ""}"${st ? ` style="${st}"` : ""}>${r.map((id) => cards[id] ?? "").join("")}${two ? handleHtml(r, ratio) : ""}${heightHandleHtml(r)}</div>`;
	}).join("")}</div>`;
	mountMirrors();
	syncAutoHeights();
	fitTimelines();
	ideasTab.setData(s.ideas, s.tasks);
	peopleTab.setData(s.people, s.projects, s.orgs);
	drawProgressLine();
}

/** ジョブの最終実行を「最終実行 / 結果」の 2 項目にまとめる */
function jobResult(job: Item | undefined): { last: string; result: string; bad: boolean } {
	const f = job?.fm ?? {};
	const last = f["last_run"] ?? "";
	const st = f["last_status"] ?? "";
	const note = f["last_note"] ?? "";
	const result = !job ? "ジョブ未設定" : !last ? "まだ実行なし" : st === "ok" ? "実行済み" : st === "skipped" ? `スキップ${note ? `（${note}）` : ""}` : st === "error" ? "エラー" : st;
	return { last: last ? last.replace("T", " ") : "—", result, bad: st === "error" || !job };
}

/** self impl mgr のカード：自動 eod と週次の自己改善（weekly-improve）の最終実行・結果、人の判断待ちの提案。ここから固定タブ「自己改善」に入る */
function selfHtml(s: VaultState): string {
	const eod = jobResult(s.jobs.find((j) => j.name === "eod"));
	const wk = jobResult(s.jobs.find((j) => j.name === "weekly-improve"));
	const msgs = s.messages.filter((m) => isOpenMsg(m) && fm(m, "from") === "self").length;
	const line = (label: string, facts: string[], bad: boolean, btn = "") =>
		`<div class="selfrow${bad ? " bad" : ""}"><span class="sf">${esc(label)}</span><span class="sf">${facts.map(esc).join("</span><span class=\"sf\">")}</span>${btn}</div>`;
	return `<section class="selfmgr ${foldCls("selfmgr")}" data-key="selfmgr">
		<h2 data-fold="selfmgr">自己改善<span class="note">self impl mgr · 自動 eod（毎日 3:00）・週次の自己改善（土日 4:00）</span></h2>
		<div class="fold-body">
		${line("eod", [`最終実行 ${eod.last}`, `結果 ${eod.result}`, `判断待ちの提案 ${msgs}`, `retro 提案 ${s.retroPending}`], eod.bad, '<button class="selfgo" type="button" data-term="self">自己改善タブを開く</button>')}
		${line("週次", [`最終実行 ${wk.last}`, `結果 ${wk.result}`], wk.bad)}
		</div>
	</section>`;
}

// ───────── アイデア・下調べ・先読み（夜のジョブと manager が書く） ─────────

const OPEN_IDEA = ["新規", "温め中"];
const isOpenIdea = (i: Item) => OPEN_IDEA.includes(fm(i, "status") || "新規");
const ideaTitle = (i: Item) => fm(i, "title") || i.name.replace(/^\d{8}-/, "");

/** tasks/<名>.md の形にそろえる（[[…]]・拡張子なしも受ける） */
function taskRef(raw: string): string {
	let t = raw.replace(/^\[\[|\]\]$/g, "").replace(/\|.*$/, "").trim();
	if (!t) return "";
	if (!t.endsWith(".md")) t += ".md";
	return `tasks/${t.split("/").pop()}`;
}
const taskName = (path: string) => path.replace(/^tasks\//, "").replace(/\.md$/, "");

function ideasOf(taskPath: string): Item[] {
	return (state?.ideas ?? []).filter((i) => isOpenIdea(i) && taskRef(fm(i, "task")) === taskPath);
}
function researchOf(t: Item): Item | undefined {
	return state?.research.find((r) => r.name === t.name || taskRef(fm(r, "task")) === t.path);
}
function lookOf(t: Item): LookaheadTask | undefined {
	return state?.lookahead?.tasks.find((x) => taskRef(x.task) === t.path);
}

/** タスクに添える小さな印：アイデアの数・下調べ・重い */
function taskBadges(t: Item): string {
	const ids = ideasOf(t.path);
	const r = researchOf(t);
	const la = lookOf(t);
	const out: string[] = [];
	if (ids.length) out.push(`<button class="tb tb-idea" type="button" data-ideas="${esc(t.path)}" title="${esc(ids.map(ideaTitle).join("\n"))}">アイデア ${ids.length}</button>`);
	if (r) out.push(`<button class="tb tb-research" type="button" data-open="${esc(r.path)}" title="${esc(`下調べ（${fm(r, "status") || "下調べ済"}・${fm(r, "updated")}）`)}">下調べ</button>`);
	if (la?.heavy && isOpenTask(t)) out.push(`<span class="tb heavy" title="${esc(la.simplify ? `絞る案: ${la.simplify}` : "重い")}">重い</span>`);
	return out.length ? `<span class="tbs">${out.join("")}</span>` : "";
}

/** タスクの「アイデア n」：1 件ならそのノート、複数ならアイデアタブをそのタスクの分に絞って開く */
function showIdeasOf(taskPath: string) {
	const ids = ideasOf(taskPath);
	if (ids.length === 1) return void openDoc(ids[0]!.path);
	openIdeasTab();
	ideasTab.focusTask(taskPath);
}

const ideasTab = new IdeasTab({
	openNote: (path) => void openDoc(path),
	talk: (path, text) => pasteQuote(path, "", text),
	readDoc: (path) => api.readDoc({ path }),
	md,
	load,
	store,
});
readerEl.appendChild(ideasTab.el);
const peopleTab = new PeopleTab({
	openNote: (path) => void openDoc(path),
	talk: (path, text) => pasteQuote(path, "", text),
	load,
	store,
});
const peopleTabEl = peopleTab.el;
readerEl.appendChild(peopleTabEl);
const sheetTabEl = document.createElement("div");
sheetTabEl.className = "reader-sheet";
sheetTabEl.hidden = true;
readerEl.appendChild(sheetTabEl);

/** 「アイデア」タブ（ideas/ を表とグラフで。中身は ideas-tab.ts） */
function openIdeasTab() {
	rememberScroll();
	if (!docTabs.some((t) => t.path === IDEAS_TAB)) docTabs.push({ path: IDEAS_TAB, label: IDEAS_LABEL, scroll: 0 });
	current = { path: IDEAS_TAB, fm: {}, body: "", mtime: 0 };
	readerEl.hidden = false;
	readerScroll.hidden = true;
	sheetTabEl.hidden = true;
	peopleTab.setVisible(false);
	if (state) ideasTab.setData(state.ideas, state.tasks);
	ideasTab.setVisible(true);
	readerPath.textContent = "アイデア（ideas/ の思いつき。表とグラフを切り替え、状態と route で絞る）";
	$("talk-about").hidden = true;
	$("open-obsidian").hidden = true;
	renderDocTabs();
}

/** 「関係者」タブ（人物ノート・PJ の関係者をグラフと表で。中身は people-tab.ts） */
function openPeopleTab() {
	rememberScroll();
	if (!docTabs.some((t) => t.path === PEOPLE_TAB)) docTabs.push({ path: PEOPLE_TAB, label: PEOPLE_LABEL, scroll: 0 });
	current = { path: PEOPLE_TAB, fm: {}, body: "", mtime: 0 };
	readerEl.hidden = false;
	readerScroll.hidden = true;
	sheetTabEl.hidden = true;
	ideasTab.setVisible(false);
	if (state) peopleTab.setData(state.people, state.projects, state.orgs);
	peopleTab.setVisible(true);
	readerPath.textContent = "関係者（memory/people の人物と memory/pj の関係者。グラフと表を切り替え、プロジェクトで絞る）";
	$("talk-about").hidden = true;
	$("open-obsidian").hidden = true;
	renderDocTabs();
}

// ───────── エージェント（対話・worker・定期実行・アプリの見張り） ─────────

const SKILL_PATH = ".claude/skills/manager-app/SKILL.md";

/** description の先頭 1 文 */
const firstSentence = (s: string) => (s.match(/^[^。.!?！？]*[。.!?！？]?/)?.[0] ?? s).slice(0, 80);

function agentsHtml(s: VaultState): string {
	const termState = (list: TermInfo[]) => {
		if (!list.length) return "なし";
		const busy = list.filter((t) => t.active).length;
		const up = list.filter((t) => t.running).length;
		return busy ? `作業中${list.length > 1 ? ` ${busy}` : ""}` : up ? `起動中${list.length > 1 ? ` ${up}` : ""}` : "休止";
	};
	const row = (o: { name: string; role: string; model: string; state: string; path: string; off?: boolean; busy?: boolean; title?: string }) =>
		`<div class="ag${o.off ? " off" : ""}"><button class="open" type="button" data-open="${esc(o.path)}" title="${esc(o.title ?? o.path)}"><span class="nm">${esc(o.name)}</span><span class="rl">${esc(o.role)}</span></button><span class="md">${esc(o.model)}</span><span class="st${o.busy ? " busy" : ""}">${esc(o.state)}</span></div>`;
	const group = (label: string, rows: string[]) => (rows.length ? `<div class="agroup"><h3>${esc(label)}<span class="n">${rows.length}</span></h3>${rows.join("")}</div>` : "");

	const main = terms.filter((t) => t.kind === "main");
	const sys = terms.filter((t) => t.kind === "system");
	const slf = terms.filter((t) => t.kind === "self");
	const subs = terms.filter((t) => t.kind === "task");

	const talk = [
		row({ name: "mgr", role: "人の窓口とルーティング。人と話し、sub mgr・worker に振る", model: main[0]?.model ?? "sonnet", state: termState(main), busy: main.some((t) => t.active), path: SKILL_PATH }),
		row({
			name: "システム改修",
			role: "sub mgr。manager システム自体の改修。実作業は worker system-engineer に出す",
			model: sys[0]?.model ?? "sonnet",
			state: termState(sys),
			busy: sys.some((t) => t.active),
			path: SKILL_PATH,
		}),
		row({
			name: "自己改善",
			role: "sub mgr（self impl mgr）。自動 eod の結果の受け取り・retro・改善提案。業務タスクとシステム改修は扱わない",
			model: slf[0]?.model ?? "sonnet",
			state: termState(slf),
			busy: slf.some((t) => t.active),
			path: SKILL_PATH,
		}),
		row({
			name: `sub mgr${subs.length ? ` ×${subs.length}` : ""}`,
			role: subs.length ? subs.map((t) => t.title).join("、") : "タスク 1 件の段取り（並行タスクが 3 件以上で mgr が立てる）",
			model: subs[0]?.model ?? "sonnet",
			state: termState(subs),
			busy: subs.some((t) => t.active),
			path: SKILL_PATH,
		}),
	];

	const sel = (kind: "model" | "effort", cur: string, fixed: readonly string[], blank: string) => {
		const opts = [...(kind === "effort" ? [""] : []), ...fixed];
		if (cur && !opts.includes(cur)) opts.push(cur); // 既にある別の値は選択肢に残す
		const label = (v: string) => (v === "" ? blank : v === "inherit" ? "inherit（継承）" : v);
		return `<select class="agsel" data-ag-${kind} aria-label="${kind}">${opts.map((v) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(label(v))}</option>`).join("")}</select>`;
	};
	const workerRows = s.agents.map((a) => {
		const name = fm(a, "name") || a.name;
		const tools = fm(a, "tools");
		const canWrite = !tools || /\b(Write|Edit|Bash|NotebookEdit)\b/.test(tools);
		const running = workers.filter((w) => w.type === name && w.state === "running").length;
		const file = a.path.split("/").pop()!;
		return `<div class="ag agw" data-ag-file="${esc(file)}" data-ag-mtime="${a.mtime}"><button class="open" type="button" data-open="${esc(a.path)}" title="${esc(fm(a, "description"))}"><span class="nm">${esc(name)}</span><span class="rl">${esc(`${canWrite ? "書ける" : "読むだけ"}。${firstSentence(fm(a, "description"))}`)}</span></button>${sel("model", fm(a, "model") || "inherit", AGENT_MODELS, "")}${sel("effort", fm(a, "effort"), AGENT_EFFORTS, "未指定")}<span class="st${running ? " busy" : ""}">${esc(running ? `作業中 ${running}` : "待機")}</span></div>`;
	});

	const jobRows = s.jobs.map((j) => {
		const on = fm(j, "enabled") !== "false";
		const last = fm(j, "last_status");
		return row({
			name: titleOf(j),
			role: `${fm(j, "title") || ""} ${fm(j, "time")} ${fm(j, "days")}`.trim(),
			model: fm(j, "model") || (fm(j, "script") ? "script" : "-"),
			state: on ? (last ? `前回 ${last}` : "有効") : "無効",
			off: !on,
			path: j.path,
			title: fm(j, "last_run") ? `前回 ${fm(j, "last_run")}（${last}）` : j.path,
		});
	});

	const st = s.docs.find((d) => d.path === "settings/manager-app.md");
	const set = (k: string) => (st ? st.fm[k] !== "false" : true);
	const watchRows = [
		row({ name: "声かけ（pulse）", role: "規則で見張り、きっかけがあれば mgr に合図を送る（LLM なし）", model: "なし", state: set("nudge") ? "有効" : "無効", off: !set("nudge"), path: "settings/manager-app.md" }),
		row({ name: "活動の記録（activity）", role: "前面ウィンドウを採り、脱線・停滞の材料にする（分類は haiku）", model: "haiku", state: set("activity") ? "有効" : "無効", off: !set("activity"), path: "settings/manager-app.md" }),
	];

	return `<section class="agents ${foldCls("agents")}" data-key="agents">
		<h2 data-fold="agents">エージェント<span class="note">押すと定義ファイルを開く</span></h2>
		<div class="fold-body">${group("対話", talk)}${group("worker（サブエージェント）", workerRows)}${workerRows.length ? '<p class="agnote">model・effort は選ぶと定義ファイルに保存する。次に起動する worker から有効</p>' : ""}${group("定期実行", jobRows)}${group("アプリの見張り", watchRows)}</div>
	</section>`;
}

// ───────── 日付 ─────────

const DAY_MS = 86_400_000;
const toDate = (s: string) => new Date(`${s}T00:00`);
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const addDays = (s: string, n: number) => ymd(new Date(toDate(s).getTime() + n * DAY_MS));
const daysBetween = (a: string, b: string) => Math.round((toDate(b).getTime() - toDate(a).getTime()) / DAY_MS);
const holidayOf = (s: string) => state?.holidays[s] ?? "";
const isOff = (s: string) => {
	const w = toDate(s).getDay();
	return w === 0 || w === 6 || !!holidayOf(s);
};
const WEEK = ["日", "月", "火", "水", "木", "金", "土"];

/** 見積（4h / 2d）を営業日数に */
function estimateDays(t: Item): number {
	const m = /^(\d+(?:\.\d+)?)\s*([hd])$/i.exec(fm(t, "estimate").trim());
	if (!m) return 0;
	const n = Number(m[1]);
	return Math.max(1, Math.ceil(m[2]!.toLowerCase() === "h" ? n / 8 : n));
}

/** 営業日で n 日戻る（土日・祝日を飛ばす） */
function backBiz(date: string, n: number): string {
	let d = date;
	while (n > 0) {
		d = addDays(d, -1);
		if (!isOff(d)) n--;
	}
	return d;
}

// ───────── ガントチャート（WBS） ─────────

const GANTT_BEFORE = 2;
const GANTT_AFTER = 14;

type GanttRow = { t: Item; depth: number; children: Item[] };

function wbsRows(s: VaultState): GanttRow[] {
	const all = s.tasks.filter((t) => fm(t, "status") !== "inbox");
	const byName = new Map(all.map((t) => [t.name, t]));
	const kids = new Map<string, Item[]>();
	const roots: Item[] = [];
	for (const t of all) {
		const p = parentOf(t);
		if (p && byName.has(p) && p !== t.name) (kids.get(p) ?? kids.set(p, []).get(p)!).push(t);
		else roots.push(t);
	}
	const order = (a: Item, b: Item) =>
		(fm(a, "wbs") || "~").localeCompare(fm(b, "wbs") || "~", undefined, { numeric: true }) || byDue(a, b);
	const rows: GanttRow[] = [];
	const seen = new Set<string>();
	const walk = (t: Item, depth: number) => {
		if (seen.has(t.name)) return;
		seen.add(t.name);
		const children = (kids.get(t.name) ?? []).sort(order);
		// 閉じたものは、開いている親の下でだけ薄く出す
		if (!isOpenTask(t) && depth === 0) return;
		rows.push({ t, depth, children });
		for (const c of children) walk(c, depth + 1);
	};
	for (const r of roots.sort(order)) walk(r, 0);
	return rows;
}

function ganttHtml(s: VaultState): string {
	const rows = wbsRows(s);
	const from = addDays(s.today, -GANTT_BEFORE);
	const days = Array.from({ length: GANTT_BEFORE + GANTT_AFTER + 1 }, (_, i) => addDays(from, i));
	const n = days.length;
	const head = days
		.map((d) => {
			const hol = holidayOf(d);
			const cls = [isOff(d) ? "off" : "", d === s.today ? "today" : "", toDate(d).getDate() === 1 ? "month" : ""].join(" ");
			return `<div class="gd ${cls}" title="${esc(hol || d)}"><span class="dn">${toDate(d).getDate() === 1 || d === from ? `${toDate(d).getMonth() + 1}/` : ""}${toDate(d).getDate()}</span><span class="dw">${hol ? "祝" : WEEK[toDate(d).getDay()]}</span></div>`;
		})
		.join("");
	const stripes = days.map((d) => `<i class="${isOff(d) ? "off" : ""}${d === s.today ? " today" : ""}"></i>`).join("");
	const fr: FoldRow[] = rows.map((r) => ({ key: r.t.path, depth: r.depth }));
	const kids = descendantCounts(fr);
	const hidden = hiddenFlags(fr, wbsCollapsed);
	// 進捗線の位置。子を持つ親は自分の進捗ではなく、開いている子孫の末端のうち最も遅れている位置に合わせる（表示時に計算。frontmatter は書かない）
	const plans = rows.map((r) => rowPlan(r.t, r.children, s.today, from, n));
	const nodes = new Map<string, PosNode>(rows.map((r, i) => [r.t.name, { own: plans[i]!.own, closed: !isOpenTask(r.t), children: [] }]));
	for (const r of rows) nodes.get(r.t.name)!.children = r.children.flatMap((c) => nodes.get(c.name) ?? []);
	const kidsX = rows.map((r) => rolledUpPosition({ ...nodes.get(r.t.name)!, own: null }));
	// 色は親（系統で最上位のタブ）に統一する。子が別のタブを持っていても行の色は親と同じ
	const tint = colorTerms(rows.map((r) => ({ path: r.t.path, depth: r.depth })), termOfTask);
	const body = rows.map((r, i) => ganttRow(r, plans[i]!, kidsX[i]!, s.today, from, n, stripes, kids[i]!, hidden[i]!, tint[i])).join("");
	return `<section class="gantt ${foldCls("gantt")}" data-key="gantt" style="--days:${n};--name-w:${nameW}px">
		<h2 data-fold="gantt">WBS<span class="note">${esc(md5(from))}〜${esc(md5(days[n - 1]!))}。斜線は準備、帯は作業（着手〜期限）、◆は期限</span></h2>
		<div class="fold-body">${
			rows.length
				? `<div class="gwrap" data-today="${daysBetween(from, s.today)}">
					<div class="gh"><div class="gname">作業<span class="gresize" data-gresize title="ドラッグで作業列の幅を変える（ダブルクリックで既定）"></span></div><div class="gdays">${head}</div></div>${body}
					<svg class="pline" aria-hidden="true"></svg>
				</div>
				<div class="glegend"><span><i class="l-line"></i>進捗線（各タスクの現在位置を結ぶ）</span><span><i class="l-beh"></i>今日より左 = 予定より遅れ</span><span><i class="l-ahd"></i>今日より右 = 予定より先行</span><span><i class="l-roll"></i>塗りの丸 = 親（子のうち最も遅れている位置）</span><span>帯の塗り = 進捗の割合</span></div>`
				: '<p class="none">タスクがない</p>'
		}</div>
	</section>`;
}

// 作業列の幅（ヘッダ右端をドラッグ。localStorage に保つ）
let nameW = parseNameW(load(NAME_W_KEY));

boardEl.addEventListener("pointerdown", (e) => {
	const h = (e.target as HTMLElement).closest<HTMLElement>("[data-gresize]");
	const sec = h?.closest<HTMLElement>(".gantt");
	if (!h || !sec) return;
	e.preventDefault();
	const x0 = e.clientX;
	const w0 = nameW;
	h.setPointerCapture(e.pointerId);
	const move = (ev: PointerEvent) => {
		nameW = clampNameW(w0 + ev.clientX - x0);
		sec.style.setProperty("--name-w", `${nameW}px`);
	};
	const up = () => {
		h.removeEventListener("pointermove", move);
		h.removeEventListener("pointerup", up);
		h.removeEventListener("pointercancel", up);
		store(NAME_W_KEY, String(nameW));
		drawProgressLine();
	};
	h.addEventListener("pointermove", move);
	h.addEventListener("pointerup", up);
	h.addEventListener("pointercancel", up);
});
boardEl.addEventListener("dblclick", (e) => {
	const sec = (e.target as HTMLElement).closest<HTMLElement>("[data-gresize]")?.closest<HTMLElement>(".gantt");
	if (!sec) return;
	nameW = parseNameW(null);
	sec.style.setProperty("--name-w", `${nameW}px`);
	store(NAME_W_KEY, String(nameW));
	drawProgressLine();
});

// 親を畳むと子孫の行を隠す（状態は localStorage の wbsCollapsed にタスクのパスで保つ。既定は開く）
const wbsCollapsed = parseCollapsed(load("wbsCollapsed"));

function wbsToggleHtml(path: string, title: string, kids: number): string {
	if (!kids) return '<span class="gtw" aria-hidden="true"></span>';
	const open = !wbsCollapsed.has(path);
	return `<button class="gtw" type="button" data-wbs-toggle="${esc(path)}" aria-expanded="${open}" aria-label="${esc(`${title} の子 ${kids} 件を${open ? "畳む" : "開く"}`)}">${open ? "▾" : "▸"}</button>`;
}

/** 畳み状態を表に当てる（描き直さないので、押したボタンのフォーカスが残る） */
function applyWbsFold() {
	const rowEls = [...boardEl.querySelectorAll<HTMLElement>(".gantt .grow[data-wbs]")];
	const fr: FoldRow[] = rowEls.map((el) => ({ key: el.dataset.wbs!, depth: Number(el.dataset.depth) || 0 }));
	const hidden = hiddenFlags(fr, wbsCollapsed);
	rowEls.forEach((el, i) => (el.hidden = hidden[i]!));
	const parents: string[] = [];
	for (const b of boardEl.querySelectorAll<HTMLButtonElement>(".gantt [data-wbs-toggle]")) {
		const key = b.dataset.wbsToggle!;
		const open = !wbsCollapsed.has(key);
		parents.push(key);
		b.setAttribute("aria-expanded", String(open));
		b.textContent = open ? "▾" : "▸";
		b.setAttribute("aria-label", (b.getAttribute("aria-label") ?? "").replace(/(畳む|開く)$/, open ? "畳む" : "開く"));
	}
	store("wbsCollapsed", serializeCollapsed(wbsCollapsed, parents));
	drawProgressLine();
}

// ───────── WBS の進捗線（イナズマ線） ─────────
// ヘッダー下端の今日から出て、見えている行の目印（.gpos）を上から順に結び、下端の今日に戻る。
// 位置は実際の DOM から取る（行の高さを計算しない）。描き直し・畳み・大きさの変化のたびに引き直す。

let lineObserved: Element | null = null;
const lineRO = new ResizeObserver(() => drawProgressLine());

function drawProgressLine() {
	const wrap = boardEl.querySelector<HTMLElement>(".gantt .gwrap");
	if (wrap !== lineObserved) {
		lineRO.disconnect();
		if (wrap) lineRO.observe(wrap);
		lineObserved = wrap;
	}
	if (!wrap) return;
	const svg = wrap.querySelector<SVGSVGElement>(":scope > .pline");
	const headDays = wrap.querySelector<HTMLElement>(":scope > .gh .gdays");
	if (!svg || !headDays) return;
	const gr = wrap.getBoundingClientRect();
	if (!gr.width || !gr.height) return; // 畳んでいる・まだ出ていない（開いたら ResizeObserver で引く）
	const hr = headDays.getBoundingClientRect();
	const n = headDays.children.length || 1;
	const todayX = hr.left - gr.left + (Number(wrap.dataset.today) + 0.5) * (hr.width / n);
	const pts: Pt[] = [{ x: todayX, y: hr.bottom - gr.top }];
	for (const el of wrap.querySelectorAll<HTMLElement>(".grow .gpos")) {
		if (el.closest<HTMLElement>(".grow")?.hidden) continue; // 畳んだ親の子は飛ばす
		const r = el.getBoundingClientRect();
		pts.push({ x: r.left - gr.left, y: r.top - gr.top, rollup: el.classList.contains("rollup") });
	}
	pts.push({ x: todayX, y: gr.height });
	svg.setAttribute("viewBox", `0 0 ${gr.width} ${gr.height}`);
	svg.innerHTML = lineSvg(pts, todayX);
}

function toggleWbs(path: string) {
	if (wbsCollapsed.has(path)) wbsCollapsed.delete(path);
	else wbsCollapsed.add(path);
	applyWbsFold();
}

type RowPlan = { start: string; due: string; progress: number; /** 自身の線の位置。予定がなければ null */ own: number | null };

/** 行の予定（着手・期限）と進捗。帯の塗りと、子のない行の進捗線で同じ値を使う */
function rowPlan(t: Item, children: Item[], today: string, from: string, n: number): RowPlan {
	const due = fm(t, "due");
	const est = estimateDays(t);
	const start = fm(t, "start") || (due && est ? backBiz(due, est - 1) : "");
	const progress = progressRatio({
		explicit: fm(t, "progress"),
		childrenDone: children.filter((c) => fm(c, "status") === "done").length,
		childrenTotal: children.length,
		stepsDone: t.prep?.stepsDone ?? 0,
		stepsTotal: t.prep?.stepsTotal ?? 0,
		done: fm(t, "status") === "done",
	});
	const pos = (d: string) => daysBetween(from, d);
	const own = ownLinePosition({ todayIdx: pos(today), startIdx: start ? pos(start) : null, dueIdx: due ? pos(due) : null, ratio: progress, n });
	return { start, due, progress, own };
}

/** kidsX は子の実績で決めた線の位置（rolledUpPosition）。null なら自身の進捗で引く */
function ganttRow({ t, depth }: GanttRow, { start, due, progress }: RowPlan, kidsX: number | null, today: string, from: string, n: number, stripes: string, kids: number, hidden: boolean, tint?: TermInfo): string {
	const closed = !isOpenTask(t);
	const r = readiness(t);
	const pos = (d: string) => daysBetween(from, d);
	const clip = (i: number) => Math.min(Math.max(i, 0), n - 1);
	const pct = (i: number) => `${(i / n) * 100}%`;
	const bars: string[] = [];

	// 準備：着手可でなければ、今日から準備の期限まで斜線
	const pd = prepDue(t);
	if (!closed && r !== "着手可" && pd) {
		const a = pos(today);
		const b = pos(pd);
		if (b < a) bars.push(`<span class="gbar prep late" style="left:${pct(clip(a))};width:${pct(1)}" title="準備の期限 ${esc(md5(pd))} を過ぎている"></span>`);
		else if (b >= 0 && a < n) bars.push(`<span class="gbar prep" style="left:${pct(clip(a))};width:${pct(clip(b) - clip(a) + 1)}" title="準備の期限 ${esc(md5(pd))}"></span>`);
	}
	// 作業：着手〜期限
	if (start && due && start <= due) {
		const a = pos(start);
		const b = pos(due);
		if (b >= 0 && a < n) {
			const late = !closed && due < today;
			const cls = ["gbar", "work", `st-${fm(t, "status")}`, late ? "late" : "", a < 0 ? "cut-l" : "", b >= n ? "cut-r" : ""].join(" ");
			bars.push(`<span class="${cls}" style="left:${pct(clip(a))};width:${pct(clip(b) - clip(a) + 1)}" title="${esc(`${md5(start)}〜${md5(due)}`)}"><b style="width:${Math.round(progress * 100)}%"></b></span>`);
		}
	}
	// 先読みの推奨開始日（控えめな印）
	const la = lookOf(t);
	if (!closed && la?.start_reco) {
		const b = pos(la.start_reco);
		if (b >= 0 && b < n) bars.push(`<span class="greco${la.heavy ? " heavy" : ""}" style="left:${pct(b)}" title="${esc(`推奨開始 ${md5(la.start_reco)}${la.effort_h ? `（約 ${la.effort_h}h）` : ""}${la.heavy && la.simplify ? `\n絞る案: ${la.simplify}` : ""}`)}"></span>`);
	}
	// 期限
	if (due) {
		const b = pos(due);
		if (b >= 0 && b < n) bars.push(`<span class="gms${!closed && due < today ? " late" : ""}" style="left:${pct(b + 0.5)}" title="期限 ${esc(md5(due))}"></span>`);
		else if (b < 0 && !closed) bars.push(`<span class="gedge l late" title="期限 ${esc(md5(due))} を過ぎている">◀ ${esc(md5(due))}</span>`);
		else if (b >= n) bars.push(`<span class="gedge r" title="期限 ${esc(md5(due))}">${esc(md5(due))} ▶</span>`);
	}

	// 進捗線の目印（開いている行だけ。完了・取り消しは線を通さない）。子を持つ親は子の最遅に合わせる
	if (!closed) {
		const x = kidsX ?? linePosition({ todayIdx: pos(today), startIdx: start ? pos(start) : null, dueIdx: due ? pos(due) : null, ratio: progress, n });
		bars.push(`<span class="gpos${kidsX !== null ? " rollup" : ""}" style="left:${pct(x)}"></span>`);
	}

	const term = termOfTask(t.path);
	const tabColor = tint ? tabColors().get(tint.id) : undefined;
	const mark = term ? (term.active ? '<span class="mk busy" title="作業中"></span>' : term.unread ? '<span class="mk unread" title="返事あり"></span>' : '<span class="mk room" title="sub mgr あり"></span>') : "";
	// 子は「親名_」の接頭辞を除いた自分の作業名だけ出す（階層はインデントと wbs 番号で示す）
	const label = depth > 0 ? childLabel(titleOf(t), parentOf(t)) : titleOf(t);
	return `<div class="grow${closed ? " closed" : ""}${term ? " has-tab" : ""}${tint ? " tc" : ""}${term && term.id === currentId ? " active" : ""}" data-wbs="${esc(t.path)}" data-depth="${depth}"${tabColor ? ` style="--tab-color:${tabColor}"` : ""}${hidden ? " hidden" : ""}>
		<div class="gname" style="--indent:${indentPx(depth)}px">
			${wbsToggleHtml(t.path, label, kids)}
			<span class="code">${esc(fm(t, "wbs"))}</span>
			<button class="open" type="button" data-open="${esc(t.path)}" title="${esc(fm(t, "next_action"))}">${mark}<span class="ready ready-${r}" title="${r}"></span><span class="gtitle" title="${esc(titleOf(t))}">${esc(label)}</span></button>
			${kids ? `<span class="gkids" title="子孫 ${kids} 件（孫以降を含む）">${kids}</span>` : ""}
			${taskBadges(t)}
			${closed ? "" : `<span class="acts"><button class="ask" type="button" data-ask="${esc(t.path)}">話す</button>${term ? `<button class="deep" type="button" data-deep="${esc(t.path)}">sub mgr</button>` : ""}</span>`}
		</div>
		<div class="gdays">${stripes}${bars.join("")}</div>
	</div>`;
}

// ───────── 今日のタイムライン ─────────

const HOUR_PX = DEFAULT_HOUR_PX;

/** 予定の種類。色で見分ける（凡例と同じ順） */
const EV_KINDS = [
	{ key: "pj", label: "案件" },
	{ key: "internal", label: "社内会議" },
	{ key: "talk", label: "面談・相談" },
	{ key: "learn", label: "勉強会・イベント" },
	{ key: "other", label: "その他" },
] as const;
type EvKind = (typeof EV_KINDS)[number]["key"];

function eventKind(title: string, projects: string[]): EvKind {
	if (/勉強会|セミナー|イベント|ハンズオン|LT|研修/.test(title)) return "learn";
	if (/面談|1on1|1on1|相談|ヒアリング|引き継ぎ|引継ぎ/i.test(title)) return "talk";
	if (projects.some((p) => p && title.includes(p)) || /分科会|顧客|お客様|打合せ|打ち合わせ|【TBD】|\[TBD\]/.test(title)) return "pj";
	if (/【社内】|社内|定例|MTG|課会|部会|朝会|Daily|振り返り/i.test(title)) return "internal";
	return "other";
}

/** 予定に付いた Meet・メモ・録画（詳細はブリーフ側。ここでは開くための印だけ） */
function evLinks(e: VaultState["plan"]["events"][number]): string {
	const out: string[] = [];
	if (e.meet) {
		const name = /teams\.microsoft/.test(e.meet) ? "Teams" : /zoom\.us/.test(e.meet) ? "Zoom" : "Meet";
		out.push(`<a class="evl meet" href="${esc(e.meet)}" title="${name} に参加">${name}</a>`);
	}
	for (const l of e.links) out.push(`<a class="evl" href="${esc(l.url)}" title="${esc(l.title)}">${esc(l.kind)}</a>`);
	return out.length ? `<span class="evls">${out.join("")}</span>` : "";
}

const hm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

/** 現在時刻の線を 1 分ごとに動かす。範囲の外に出たら描き直す */
setInterval(() => {
	const tl = document.querySelector<HTMLElement>(".tl[data-today='1']");
	if (!tl) return;
	const d = new Date();
	const min = d.getHours() * 60 + d.getMinutes();
	const startH = Number(tl.dataset.start);
	const endH = Number(tl.dataset.end);
	if (min < startH * 60 || min > endH * 60 || hm(d) === "00:00") return renderBoard();
	const line = tl.querySelector<HTMLElement>(".now");
	if (!line) return renderBoard();
	// 文を選んでいる最中は描き直さず、線だけ動かす（選択の操作を邪魔しない）
	const selecting = !window.getSelection()?.isCollapsed;
	if (!selecting) return renderBoard(); // 終わった予定・進行中の予定の見た目も合わせる
	line.style.top = hy((min - startH * 60) / 60);
	line.querySelector("span")!.textContent = hm(d);
}, 60_000);

/** タイムライン内の実行状況の表示設定（全体のチェックと、カテゴリごとのチェック。localStorage の timelineRuns） */
let runsVis: RunsVis = parseVis(load("timelineRuns"));
boardEl.addEventListener("change", (e) => {
	const el = e.target as HTMLInputElement;
	const k = el.dataset["runsvis"];
	if (!k) return;
	if (k === "all") runsVis = { ...runsVis, show: el.checked };
	else if (k === "agents") runsVis = { ...runsVis, agents: el.checked };
	else runsVis = { ...runsVis, hidden: el.checked ? runsVis.hidden.filter((x) => x !== k) : [...new Set([...runsVis.hidden, k as RunsVis["hidden"][number]])] };
	store("timelineRuns", serializeVis(runsVis));
	renderBoard();
});

/** タイムラインのバーの即時ポップアップ（data-pop の全文。遅延のある title は使わない。pointer-events なし） */
const tlPop = document.createElement("div");
tlPop.className = "tlpop";
tlPop.hidden = true;
document.body.appendChild(tlPop);
const popMove = (x: number, y: number) => {
	const p = placePopup(x, y, { w: tlPop.offsetWidth, h: tlPop.offsetHeight }, { w: window.innerWidth, h: window.innerHeight });
	tlPop.style.left = `${p.left}px`;
	tlPop.style.top = `${p.top}px`;
};
let popTimer = 0;
const popHide = () => {
	tlPop.hidden = true;
	tlPop.classList.remove("rows");
};
/** 区間の一覧を持つポップアップは、バーからポップアップへカーソルを移せるよう少し猶予をおいて消す */
const popHideSoon = () => {
	clearTimeout(popTimer);
	popTimer = window.setTimeout(popHide, tlPop.classList.contains("rows") ? 250 : 0);
};
boardEl.addEventListener("pointerover", (e) => {
	const el = (e.target as HTMLElement).closest<HTMLElement>("[data-pop]");
	if (!el || !boardEl.contains(el)) return;
	clearTimeout(popTimer);
	const { head, rest } = splitPop(el.dataset["pop"] ?? "");
	let rows: { t: string; j: string }[] = [];
	try {
		rows = el.dataset["prows"] ? (JSON.parse(el.dataset["prows"]) as typeof rows) : [];
	} catch {}
	tlPop.classList.toggle("rows", rows.length > 0);
	tlPop.innerHTML = `<b>${esc(head)}</b>${rows.map((r) => `<div class="r"${r.j ? ` data-pjump="${esc(r.j)}"` : ""}>${esc(r.t)}</div>`).join("")}${rest ? `<span>${esc(rest)}</span>` : ""}`;
	tlPop.hidden = false;
	popMove(e.clientX, e.clientY);
});
boardEl.addEventListener("pointermove", (e) => {
	// 一覧つきは動かさない（カーソルを移せるように）
	if (!tlPop.hidden && !tlPop.classList.contains("rows") && (e.target as HTMLElement).closest("[data-pop]")) popMove(e.clientX, e.clientY);
});
boardEl.addEventListener("pointerout", (e) => {
	const to = e.relatedTarget as HTMLElement | null;
	if (!to?.closest?.("[data-pop]")) popHideSoon();
});
boardEl.addEventListener("pointerleave", (e) => {
	if (!(e.relatedTarget as HTMLElement | null)?.closest?.(".tlpop")) popHideSoon();
});
tlPop.addEventListener("pointerenter", () => clearTimeout(popTimer));
tlPop.addEventListener("pointerleave", popHideSoon);
tlPop.addEventListener("click", (e) => {
	const r = (e.target as HTMLElement).closest<HTMLElement>("[data-pjump]");
	if (r) doJump(r.dataset["pjump"]!);
});

/** バーの属性：ジャンプ先（data-jump）とポップアップ（data-pop。クリックの結果も 1 行出す）。ジャンプ先が無ければ nojump（pointer にしない） */
function jumpAttrs(j: Jump, pop: string): string {
	const popText = `${pop}\n${jumpLabel(j)}`;
	return j.type === "none" ? `data-nojump data-pop="${esc(popText)}"` : `data-jump="${esc(`${j.type}:${j.target}`)}" data-pop="${esc(popText)}"`;
}
/** まとめたバーのポップアップの区間一覧（各行から個別の元データへジャンプできる）。1 区間だけなら付けない */
function prowsAttr(b: { items: { from: string; to: string; a: number; b: number; task: string; app: string; summary: string }[] }, date: string, s: VaultState): string {
	if (b.items.length < 2) return "";
	const { rows, more } = popRows(b.items);
	const list = rows.map((it) => {
		const j = activityJump(it, date, (n) => s.tasks.some((t) => t.name === n));
		const what = [it.app, it.summary].filter(Boolean).join(" · ");
		return { t: `${it.from}-${it.to}（${fmtDur(it.b - it.a)}） ${what}${it.task ? ` [${it.task}]` : ""}`, j: j.type === "none" ? "" : `${j.type}:${j.target}` };
	});
	if (more) list.push({ t: `ほか ${more} 件`, j: "" });
	return ` data-prows="${esc(JSON.stringify(list))}"`;
}
/** バーのクリック：ジャンプ先の種類ごとに既存の開き方に合わせる */
boardEl.addEventListener("click", (e) => {
	const t = e.target as HTMLElement;
	if (t.closest("a, button")) return;
	const el = t.closest<HTMLElement>("[data-jump]");
	if (el) doJump(el.dataset["jump"]!);
});
function doJump(raw: string) {
	if (!state) return;
	const k = raw.slice(0, raw.indexOf(":"));
	const target = raw.slice(raw.indexOf(":") + 1);
	if (k === "doc") void openDoc(target);
	else if (k === "url" || k === "file") openLink(k, target);
	else if (k === "term") void showTerm(target);
	else if (k === "log") void api.openPath({ path: `${state.managerDir}/${target}` }).then((r) => !r.ok && toast(`開けなかった: ${target}`));
	tlPop.hidden = true;
}

// ───────── タイムブロック（DailyNote の Goal 配下。今日だけ編集できる。過去日は表示のみ） ─────────

let tbCache: { date: string; blocks: TimeBlock[] } | null = null;
const tbLoading = new Set<string>();
async function tbLoad(date: string) {
	if (tbLoading.has(date)) return;
	tbLoading.add(date);
	try {
		const r = await api.timeblocks({ date });
		const changed = tbCache?.date !== date || JSON.stringify(tbCache.blocks) !== JSON.stringify(r.blocks);
		tbCache = { date, blocks: r.blocks };
		if (changed && (tlDate ?? state?.today) === date) renderBoard();
	} catch {
		if (tbCache?.date !== date) tbCache = { date, blocks: [] };
	} finally {
		tbLoading.delete(date);
	}
}
// 外（Obsidian など）で DailyNote が編集されても追従する
setInterval(() => {
	if (!boardDragging && state) void tbLoad(tlDate ?? state.today);
}, 30_000);
window.addEventListener("focus", () => state && void tbLoad(tlDate ?? state.today));

/** DailyNote へ編集を依頼する。失敗（行が見つからない等）は通知して、最新の一覧に戻す */
async function tbEdit(req: Omit<Parameters<typeof api.timeblockEdit>[0], "date">) {
	if (!state) return;
	const date = state.today;
	try {
		const r = await api.timeblockEdit({ date, ...req });
		tbCache = { date, blocks: r.blocks };
		if (!r.ok) toast(`タイムブロック: ${r.reason ?? "失敗"}`);
		else if (r.notice) toast(r.notice);
	} catch (e) {
		toast(`タイムブロック: ${String(e)}`);
	}
	renderBoard();
}

/** alt+クリックで、ブロックの [[ノート#見出し]] をタブで開く。ノートの解決は noteHeadings と同じ Obsidian の規則。作成はしない */
async function tbOpenNote(title: string) {
	if (!state) return;
	const lk = parseLink(title);
	let r: { found: boolean; path: string };
	try {
		r = await api.noteHeadings({ name: lk.note });
	} catch {
		return toast(`ノートを探せなかった: ${lk.note}`);
	}
	if (!r.found) return toast(`ノートが見つからない: ${lk.note}（作成はしない）`);
	await openDoc(`${state.managerDir.replace(/\/[^/]+$/, "")}/${r.path}`);
	if (!lk.heading) return;
	const hs = [...docEl.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6")];
	const i = headingIndex(hs.map((h) => h.textContent ?? ""), lk.heading);
	if (i >= 0) hs[i]!.scrollIntoView({ block: "start" });
	else toast(`見出しが見つからない: ${lk.heading}（ノートは開いた）`);
}
boardEl.addEventListener("click", (e) => {
	if (!e.altKey) return;
	const blk = (e.target as HTMLElement).closest<HTMLElement>(".rns.tb .tbk:not(.tbghost)");
	if (!blk?.dataset["tbk"]) return;
	e.preventDefault();
	void tbOpenNote((JSON.parse(blk.dataset["tbk"]) as { title: string }).title);
});

const TB_THRESHOLD = 5;
/** レーン上の y → 0:00 からの分。レーンの矩形との比で出す（CSS zoom・ピンチ・スクロールに依らない。minutesFromPointer 参照） */
function tbMinutesAt(lane: HTMLElement, clientY: number): number {
	const r = lane.getBoundingClientRect();
	return minutesFromPointer(clientY, r.top, r.height);
}
const tbKeyOf = (el: HTMLElement) => JSON.parse(el.dataset["tbk"]!) as { start: string; end: string; title: string };
// 直近に使ったノート名（新規ブロックの初期値と候補に使う）と、見出しの候補（ノートごとに控える）
let tbRecent: string[] = (() => {
	try {
		const v = JSON.parse(load("tbRecentNotes") ?? "[]") as unknown;
		return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
	} catch {
		return [];
	}
})();
const tbHeads = new Map<string, string[]>();
async function tbHeadingsOf(note: string): Promise<string[]> {
	const n = note.trim();
	if (!n) return [];
	if (tbHeads.has(n)) return tbHeads.get(n)!;
	try {
		const r = await api.noteHeadings({ name: n });
		tbHeads.set(n, r.found ? r.headings : []);
	} catch {
		tbHeads.set(n, []);
	}
	return tbHeads.get(n)!;
}

/**
 * 時刻（15 分刻みの選択）・ノート・見出しの入力欄。作成直後・提案の確定・ダブルクリックの編集で同じ UI。
 * ノート欄は「今日の Goal のノート + 直近に使ったノート」から絞り込み、見出し欄は選んだノートの既存の見出しから選べる（自由入力も可）。
 * 候補は ↑↓ で選び、Tab / Enter で確定。候補を選んでいないときの Enter が保存（IME 変換中の Enter は確定にしない）。Esc・フォーカス外れで取り消し。
 * 終了 ≤ 開始・ノート名が空などは保存せず、欄に理由を出す。ノートの読み取りだけで、ノートは作らない。
 */
function tbEditor(
	anchor: HTMLElement,
	init: { start: string; end: string; note: string; heading: string; alias: string },
	onOk: (v: { start: string; end: string; title: string }) => void,
	onCancel: () => void,
) {
	boardDragging = true; // 入力中は描き直さない
	const box = document.createElement("div");
	box.className = "tbedit";
	const sel = (cls: string, cur: string) => `<select class="${cls}">${optionsWith(cur).map((t) => `<option${t === cur ? " selected" : ""}>${t}</option>`).join("")}</select>`;
	box.innerHTML = `<div class="tr">${sel("s", init.start)}<span>-</span>${sel("e", init.end)}</div>
		<div class="fld"><input class="n" placeholder="ノート" value="${esc(init.note)}"><div class="cands" hidden></div></div>
		<div class="fld"><input class="h" placeholder="見出し（任意）" value="${esc(init.heading)}"><div class="cands" hidden></div></div><div class="er"></div>`;
	document.body.appendChild(box);
	const r = anchor.getBoundingClientRect();
	const p = placePopup(r.right, r.top, { w: box.offsetWidth, h: box.offsetHeight }, { w: window.innerWidth, h: window.innerHeight }, 6);
	box.style.left = `${p.left}px`;
	box.style.top = `${p.top}px`;
	const q = <T extends HTMLElement>(s: string) => box.querySelector<T>(s)!;
	const s = q<HTMLSelectElement>(".s");
	const e = q<HTMLSelectElement>(".e");
	const n = q<HTMLInputElement>(".n");
	const h = q<HTMLInputElement>(".h");
	const er = q<HTMLElement>(".er");
	let done = false;
	let headings: string[] = [];
	const close = () => {
		done = true;
		box.remove();
		boardDragging = false;
	};
	const value = () => ({ start: s.value, end: e.value, note: n.value.trim(), heading: h.value.trim() });
	const problem = (): string | null => validateLink(value()) ?? tbValidate({ start: s.value, end: e.value, title: buildLink(value()) });
	const submit = () => {
		const bad = problem();
		er.textContent = bad ?? "";
		box.classList.toggle("bad", !!bad);
		if (bad) return;
		const v = value();
		close();
		tbRecent = pushRecent(tbRecent, v.note);
		store("tbRecentNotes", JSON.stringify(tbRecent));
		onOk({ start: v.start, end: v.end, title: buildLink({ note: v.note, heading: v.heading, alias: init.alias }) });
	};
	const cancel = () => {
		if (done) return;
		close();
		onCancel();
	};
	// 候補リスト（自前）。active は選択中の行（-1 は未選択）
	const suggest = (input: HTMLInputElement, list: HTMLElement, source: () => string[], after: () => void) => {
		let items: string[] = [];
		let active = -1;
		const draw = () => {
			items = filterCandidates(source(), input.value);
			if (active >= items.length) active = -1;
			list.hidden = items.length === 0;
			list.innerHTML = items.map((x, i) => `<div class="c${i === active ? " on" : ""}" data-i="${i}">${esc(x)}</div>`).join("");
		};
		const choose = (i: number) => {
			input.value = items[i]!;
			list.hidden = true;
			active = -1;
			after();
		};
		input.addEventListener("input", () => {
			active = -1;
			draw();
		});
		input.addEventListener("focus", () => {
			active = -1;
			draw();
		});
		input.addEventListener("keydown", (ev) => {
			if (ev.isComposing || ev.keyCode === 229) return;
			const open = !list.hidden && items.length > 0;
			if (open && ev.key === "ArrowDown") (ev.preventDefault(), (active = (active + 1) % items.length), draw());
			else if (open && ev.key === "ArrowUp") (ev.preventDefault(), (active = (active - 1 + items.length) % items.length), draw());
			else if (open && ev.key === "Tab") (ev.preventDefault(), choose(Math.max(active, 0)));
			else if (open && ev.key === "Enter" && active >= 0) (ev.preventDefault(), ev.stopPropagation(), choose(active));
		});
		list.addEventListener("mousedown", (ev) => {
			const c = (ev.target as HTMLElement).closest<HTMLElement>("[data-i]");
			if (c) (ev.preventDefault(), choose(Number(c.dataset["i"])));
		});
		return { hide: () => (list.hidden = true) };
	};
	const goalNotes = (tbCache?.blocks ?? []).map((b) => parseLink(b.title).note);
	const refreshHeadings = () => void tbHeadingsOf(n.value).then((hs) => (headings = hs));
	suggest(n, box.querySelectorAll<HTMLElement>(".cands")[0]!, () => noteCandidates(goalNotes, tbRecent), () => (refreshHeadings(), h.focus()));
	suggest(h, box.querySelectorAll<HTMLElement>(".cands")[1]!, () => headings, () => {});
	n.addEventListener("input", () => {
		clearTimeout(headTimer);
		headTimer = window.setTimeout(refreshHeadings, 250);
	});
	let headTimer = 0;
	refreshHeadings();
	box.addEventListener("keydown", (ev) => {
		if (ev.key === "Enter" && !ev.isComposing && ev.keyCode !== 229 && !ev.defaultPrevented) submit();
		else if (ev.key === "Escape") cancel();
		ev.stopPropagation();
	});
	for (const x of [s, e, n, h]) x.addEventListener("input", () => ((er.textContent = ""), box.classList.remove("bad")));
	box.addEventListener("focusout", () => setTimeout(() => !done && !box.contains(document.activeElement) && cancel(), 0));
	(init.note ? h : n).focus();
	(init.note ? h : n).select?.();
}
function tbEditTitle(el: HTMLElement) {
	if (document.querySelector(".tbedit")) return;
	const key = tbKeyOf(el);
	const lk = parseLink(key.title);
	tbEditor(el, { start: key.start, end: key.end, note: lk.note, heading: lk.heading, alias: lk.alias }, (v) => (v.start !== key.start || v.end !== key.end || v.title !== key.title ? void tbEdit({ op: "update", key, to: v }) : renderBoard()), () => renderBoard());
}
boardEl.addEventListener("dblclick", (e) => {
	const el = (e.target as HTMLElement).closest<HTMLElement>(".tbw .tbk:not(.done)");
	if (el && !(e.target as HTMLElement).closest(".tbx")) tbEditTitle(el);
});
boardEl.addEventListener("click", (e) => {
	const t = e.target as HTMLElement;
	const del = t.closest<HTMLElement>(".tbw [data-tbdel]");
	if (del) {
		const blk = del.closest<HTMLElement>(".tbk")!;
		if (del.classList.contains("arm")) return void tbEdit({ op: "remove", key: tbKeyOf(blk) });
		del.classList.add("arm");
		del.textContent = "削除?";
		window.setTimeout(() => {
			del.classList.remove("arm");
			del.textContent = "×";
		}, 3000);
		return;
	}
	if (state && t.closest(".tbw [data-tbsugx]")) {
		// × は確定しない。この提案だけ非表示にする
		sugPrefs = hideSug(sugPrefs, state.today, sugOf(t));
		sugSave();
		return renderBoard();
	}
	if (state && t.closest("[data-sugrestore]")) {
		sugPrefs = restoreSug(sugPrefs, state.today);
		sugSave();
		return renderBoard();
	}
	const sug = t.closest<HTMLElement>(".tbw [data-tbsug]");
	if (sug && !document.querySelector(".tbedit")) {
		// 提案も同じ入力欄を通す。ノート名は `yymmdd 予定名` が初期値で、既存のノートに変えられる
		const g = JSON.parse(sug.dataset["tbsug"]!) as { start: string; end: string; title: string };
		tbEditor(sug, { start: g.start, end: g.end, note: g.title, heading: "", alias: "" }, (v) => void tbEdit({ op: "add", to: v }), () => renderBoard());
	}
});
/** ドラッグ: 空き時間で新規作成、ブロック本体で移動、下端で終了時刻の変更（15 分刻み） */
boardEl.addEventListener("pointerdown", (e) => {
	const lane = (e.target as HTMLElement).closest<HTMLElement>(".rns.tbw");
	if (!lane || e.button !== 0 || e.altKey) return; // alt は「ノートを開く」専用。alt+ドラッグでは何も始めない（誤爆防止）
	const t = e.target as HTMLElement;
	if (t.closest(".tbx, input, .tbs")) return;
	const blk = t.closest<HTMLElement>(".tbk:not(.done)");
	const laneH = lane.getBoundingClientRect().height;
	const y0 = e.clientY;
	const mode = blk ? (t.closest(".tbr") ? "resize" : "move") : "create";
	const key = blk ? tbKeyOf(blk) : null;
	const s0 = key ? tbMin(key.start) : 0;
	const e0 = key ? tbMin(key.end) : 0;
	const m0 = tbMinutesAt(lane, y0);
	let started = false;
	let range = { start: s0, end: e0 };
	let ghost: HTMLElement | null = null;
	const show = (r: { start: number; end: number }) => {
		const el = blk ?? ghost!;
		// レーン高さに対する % で置く（px に直さないので zoom の影響を受けない）
		el.style.top = `${pctOfDay(r.start)}%`;
		el.style.height = `${pctOfDay(r.end) - pctOfDay(r.start)}%`;
		// 15 分ごとに吸い付いた範囲の時刻を表示
		let lab = el.querySelector<HTMLElement>(".tbt");
		if (!lab) el.appendChild((lab = Object.assign(document.createElement("span"), { className: "tbt" })));
		lab.textContent = rangeLabel(r.start, r.end);
	};
	const move = (ev: PointerEvent) => {
		if (!started) {
			if (Math.abs(ev.clientY - y0) < TB_THRESHOLD) return;
			started = true;
			boardDragging = true;
			if (mode === "create") {
				ghost = document.createElement("div");
				ghost.className = "tbk tbghost";
				ghost.style.left = "0";
				ghost.style.width = "100%";
				lane.appendChild(ghost);
			}
		}
		const dMin = deltaMinutes(ev.clientY - y0, laneH);
		range = mode === "move" ? moveRange(s0, e0, dMin) : mode === "resize" ? resizeEnd(s0, e0, dMin) : dragRange(m0, tbMinutesAt(lane, ev.clientY));
		show(range);
	};
	const end = (apply: boolean) => {
		window.removeEventListener("pointermove", move);
		window.removeEventListener("pointerup", up);
		window.removeEventListener("pointercancel", cancel);
		if (!started) return;
		boardDragging = false;
		if (!apply) return void (ghost?.remove(), renderBoard());
		if (mode === "create") {
			// 範囲が決まったので、時刻とノート名の入力欄を出す（Enter で作る）
			const g = ghost!;
			tbEditor(g, { start: fmtHm(range.start), end: fmtHm(range.end), note: tbRecent[0] ?? "", heading: "", alias: "" }, (v) => void tbEdit({ op: "add", to: v }), () => renderBoard());
		} else if (key && (range.start !== s0 || range.end !== e0)) void tbEdit({ op: "update", key, to: { start: fmtHm(range.start), end: fmtHm(range.end), title: key.title } });
		else renderBoard();
	};
	const up = () => end(true);
	const cancel = () => end(false);
	window.addEventListener("pointermove", move);
	window.addEventListener("pointerup", up);
	window.addEventListener("pointercancel", cancel);
});

// カレンダー提案（点線）の表示設定と非表示（日付 × 提案単位。localStorage の tbSuggest。14 日で掃除）
let sugPrefs: SuggestPrefs = state0Prune(parsePrefs(load("tbSuggest")));
function state0Prune(p: SuggestPrefs): SuggestPrefs {
	const d = new Date();
	const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
	return pruneSug(p, today);
}
const sugSave = () => store("tbSuggest", serializePrefs(sugPrefs));
const sugOf = (el: HTMLElement) => JSON.parse(el.closest<HTMLElement>("[data-tbsug]")!.dataset["tbsug"]!) as { start: string; end: string; title: string };
boardEl.addEventListener("change", (e) => {
	const el = e.target as HTMLInputElement;
	if (!("sugshow" in el.dataset)) return;
	sugPrefs = { ...sugPrefs, show: el.checked };
	sugSave();
	renderBoard();
});
/** タイムラインの表示日。null は今日。保存しない（再読込で今日に戻る） */
let tlDate: string | null = null;
let tlPast: { date: string; plan: VaultState["plan"]; activities: ActivitySpan[] } | null = null;
let tlDates: string[] = [];
const tlLoad = async (date: string) => {
	try {
		const r = await api.dayView({ date });
		tlDates = r.activityDates;
		tlPast = { date, plan: r.plan, activities: r.activities };
	} catch {
		tlPast = { date, plan: { date, allDay: [], events: [], fetched: "" }, activities: [] };
	}
	if (tlDate === date) renderBoard();
};
boardEl.addEventListener("click", (e) => {
	const b = (e.target as HTMLElement).closest<HTMLElement>("[data-tlday]");
	if (!b || !state || b.hasAttribute("disabled")) return;
	const today = state.today;
	const view = tlDate ?? today;
	const k = b.dataset["tlday"];
	const next = k === "today" ? today : shiftDay(view, k === "prev" ? -1 : 1, today, earliestDay(today, tlDates));
	if (next === view && k !== "today") return;
	tlDate = next === today ? null : next;
	tlScrollH = VIEW_FROM;
	if (tlDate) {
		tlPast = null;
		void tlLoad(tlDate);
	}
	renderBoard();
});
// 起動時に記録のある日付の範囲を知っておく（前日ボタンの有効・無効）
void api.dayView({ date: "1970-01-01" }).then((r) => (tlDates = r.activityDates)).catch(() => {});

function timelineHtml(s: VaultState): string {
	// 案件名はタスクの project から拾う（社内は除く）
	const projects = [...new Set(s.tasks.map((t) => fm(t, "project")).filter((p) => p && p !== "社内"))];
	if (tlDate && tlDate >= s.today) tlDate = null;
	const viewDate = tlDate ?? s.today;
	const past = !isLiveDay(viewDate, s.today);
	const loading = past && tlPast?.date !== viewDate;
	const plan = !past ? s.plan : loading ? { date: viewDate, allDay: [], events: [], fetched: "" } : tlPast!.plan;
	const acts = !past ? s.activities : loading ? [] : tlPast!.activities;
	const earliest = earliestDay(s.today, tlDates);
	const wd = ["日", "月", "火", "水", "木", "金", "土"][new Date(`${viewDate}T00:00`).getDay()];
	const nav = `<div class="tlnav"><button type="button" data-tlday="prev"${canPrev(viewDate, earliest) ? "" : " disabled"}>◀ 前日</button><button type="button" data-tlday="today"${past ? "" : " disabled"}>今日</button><button type="button" data-tlday="next"${canNext(viewDate, s.today) ? "" : " disabled"}>翌日 ▶</button><span class="tld">${esc(viewDate)}（${wd}）${past ? "・過去" : ""}</span></div>`;
	const pastNote = !past
		? ""
		: loading
			? '<p class="none">読み込み中…</p>'
			: [!hasPlanRange(viewDate, s.today) ? "この日の予定は保存されていない（カレンダーの取得は前日〜14 日後のみ）" : "", !acts.length ? "この日の活動記録なし" : "", "worker の稼働は直近 12 時間ぶんしか残らない"].filter(Boolean).map((t) => `<p class="none">${esc(t)}</p>`).join("");
	const toMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
	const evs = plan.events
		.map((e) => ({ ...e, a: toMin(e.start), b: Math.max(toMin(e.end), toMin(e.start) + 15) }))
		.sort((x, y) => x.a - y.a || y.b - x.b);
	// 9:00〜21:00。外に予定があれば、また今日なら今の時刻まで広げる
	const nowD = new Date();
	const nowMin0 = nowD.getHours() * 60 + nowD.getMinutes();
	const isToday = !past;
	// 実行状況（活動の区間と worker の稼働）。今日の分だけ
	const allBars = buildRunBars(acts, workers, new Date(`${viewDate}T00:00`), Date.now(), ACT_LABEL, isToday);
	const bars = visibleBars(allBars, runsVis);
	const agents = visibleAgents(allBars, runsVis);
	// 0:00〜24:00 をすべて描き、基本の 6:00〜21:00 以外はカード内スクロールで見る（範囲は広げない）
	const startH = 0;
	const endH = 24;
	// 重なりは横に並べる
	const lanes: number[] = [];
	const placed = evs.map((e) => {
		let lane = lanes.findIndex((end) => end <= e.a);
		if (lane < 0) lane = lanes.push(0) - 1;
		lanes[lane] = e.b;
		return { ...e, lane };
	});
	const groupLanes = (e: (typeof placed)[number]) =>
		Math.max(...placed.filter((o) => o.a < e.b && o.b > e.a).map((o) => o.lane)) + 1;
	const hours = Array.from({ length: endH - startH + 1 }, (_, i) => startH + i);
	const now = new Date();
	const nowMin = now.getHours() * 60 + now.getMinutes();
	const showNow = isToday && nowMin >= startH * 60 && nowMin <= endH * 60;
	const y = (min: number) => (min - startH * 60) / 60; // 開始時刻からの時間数
	const lane = (list: typeof bars, cls: string) => {
		if (!list.length) return "";
		const n = Math.max(...list.map((b) => b.lane)) + 1;
		return `<div class="rns ${cls}" style="${colStyle(cls)}">${list
			.map(
				(b) =>
					`<div class="rn${b.live ? " live" : ""}" style="--h:${runColor(b.cat)};top:${hy(y(b.a))};height:${hlen(y(b.b) - y(b.a), 2, 4)};left:${(b.lane / n) * 100}%;width:${100 / n}%" ${jumpAttrs(b.cat === "worker" ? workerJump(b.termId, (id) => terms.some((t) => t.id === id)) : activityJump(b, viewDate, (nm) => s.tasks.some((t) => t.name === nm)), b.title)}${prowsAttr(b, viewDate, s)}>${esc(b.text)}</div>`,
			)
			.join("")}</div>`;
	};
	// 列: カレンダー | タイムブロック | 活動記録 | エージェント稼働（出す列だけで幅を配る）
	const cols = laneColumns(["cal", "tb", ...(bars.length ? ["act"] : []), ...(agents.length ? ["ag"] : [])]);
	const col = (k: string) => cols.find((x) => x.key === k)!;
	const colStyle = (k: string) => `left:${col(k).left}%;width:${col(k).width}%`;
	const tbBlocks = tbCache?.date === viewDate ? tbCache.blocks : [];
	if (tbCache?.date !== viewDate) void tbLoad(viewDate);
	const allSugs = isToday ? suggestBlocks(plan.events, tbBlocks, viewDate) : [];
	const { shown: sugs, hiddenCount: sugHidden } = visibleSuggestions(allSugs, sugPrefs, viewDate);
	const tbItems = [
		...tbBlocks.map((b) => ({ kind: "b" as const, a: tbMin(b.start), b: tbMin(b.end), blk: b, sug: null })),
		...sugs.map((g) => ({ kind: "s" as const, a: tbMin(g.start), b: tbMin(g.end), blk: null, sug: g })),
	];
	const tbLanes = assignLanes(tbItems);
	const tbN = tbLanes.length ? Math.max(...tbLanes) + 1 : 1;
	const tbHtml = `<div class="rns tb${isToday ? " tbw" : ""}" data-tbw="${isToday ? 1 : 0}" style="${colStyle("tb")}">${tbItems
		.map((it, i) => {
			const pos = `top:${hy(y(it.a))};height:${hlen(y(it.b) - y(it.a), 2, 4)};left:calc((100% - var(--gap)) * ${tbLanes[i]! / tbN});width:calc((100% - var(--gap)) / ${tbN})`; // 右端に新規作成用の余白（--gap）を空ける
			if (it.kind === "s")
				return `<div class="tbs" style="${pos}" data-tbsug="${esc(JSON.stringify(it.sug))}" data-pop="${esc(`${it.sug!.start}-${it.sug!.end} ${it.sug!.title}\nカレンダーからの提案。クリックでタイムブロックにする（DailyNote の Goal に書く）`)}"><span class="tt">${esc(it.sug!.title)}</span><button class="tbsx" type="button" data-tbsugx title="この提案を非表示にする">×</button></div>`;
			const b = it.blk!;
			const key = esc(JSON.stringify({ start: b.start, end: b.end, title: b.title }));
			const edit = isToday && !b.done;
			const lk = parseLink(b.title);
			const label = lk.heading ? `${lk.note} › ${lk.heading}` : lk.note;
			return `<div class="tbk${b.done ? " done" : ""}" style="${pos};--h:oklch(0.74 0.12 ${noteHue(lk.note)})" data-tbk="${key}" data-pop="${esc(`${b.start}-${b.end} ${b.title}${b.done ? "\n完了済み（編集しない）" : edit ? "\nドラッグで時間変更・ダブルクリックで名前変更・alt+クリックでノートを開く" : ""}`)}"><span class="tt">${esc(label)}</span>${edit ? '<button class="tbx" type="button" data-tbdel title="削除（2 回押す）">×</button><i class="tbr"></i>' : ""}</div>`;
		})
		.join("")}</div>`;
	const runsHtmlBars = tbHtml + lane(bars, "act") + lane(agents, "ag");
	const hasWorker = allBars.some((b) => b.cat === "worker");
	const hasAct = allBars.some((b) => b.cat !== "worker");
	const runsLegend = hasAct || hasWorker
		? `<div class="legend runs-legend">${
				hasAct
					? `<label><input type="checkbox" data-runsvis="all"${runsVis.show ? " checked" : ""}> 活動記録を表示</label>${RUN_CATS.filter((k) => k.key !== "worker" && allBars.some((b) => b.cat === k.key))
							.map((k) => `<label style="--h:${runColor(k.key)}"><input type="checkbox" data-runsvis="${k.key}"${runsVis.hidden.includes(k.key as RunsVis["hidden"][number]) ? "" : " checked"}${runsVis.show ? "" : " disabled"}><i></i>${k.label}</label>`)
							.join("")}`
					: ""
			}${hasWorker ? `<label style="--h:${runColor("worker")}"><input type="checkbox" data-runsvis="agents"${runsVis.agents ? " checked" : ""}><i></i>エージェント稼働を表示</label>` : ""}</div>`
		: "";
	return `<div class="timeline">
		${nav}${pastNote}
		<div class="tlcols">${cols.map((x) => `<span style="flex:0 0 ${x.width}%">${{ cal: "カレンダー（予定）", tb: "タイムブロック", act: "活動記録", ag: "エージェント稼働" }[x.key]}</span>`).join("")}</div>
		${plan.allDay.length ? `<div class="allday">${plan.allDay.map((a) => `<span>${esc(a)}</span>`).join("")}</div>` : ""}
		<div class="tlwrap"><div class="tlw" data-hours="${VIEW_HOURS}">
		<div class="tl" data-start="${startH}" data-end="${endH}" data-today="${isToday ? 1 : 0}" style="height:${hy(endH - startH)}">
			${hours.map((h) => `<div class="hr" style="top:${hy(h - startH)}"><span>${h}:00</span></div>`).join("")}
			<div class="evs" style="width:${col("cal").width}%">
				${placed
					.map((e) => {
						const lanesN = groupLanes(e);
						const past = isToday && e.b <= nowMin;
						const ongoing = isToday && e.a <= nowMin && nowMin < e.b;
						const kind = eventKind(e.title, projects);
						return `<div class="ev k-${kind}${e.status === "辞退" ? " declined" : ""}${e.status === "未回答" ? " pending" : ""}${past ? " past" : ""}${ongoing ? " ongoing" : ""}" style="top:${hy(y(e.a))};height:${hlen(y(e.b) - y(e.a), 2, 16)};left:${(e.lane / lanesN) * 100}%;width:${100 / lanesN}%" ${jumpAttrs(eventJump(e, hasPlanRange(viewDate, s.today), s.briefs.some((x) => x.name === viewDate), `memory/briefs/${viewDate}.md`), `${e.start}-${e.end} ${e.title}${e.status ? `（${e.status}）` : ""}\n種類: ${EV_KINDS.find((k) => k.key === kind)!.label}${e.note ? `\n${e.note}` : ""}${e.meet ? `\n会議リンク: ${e.meet}` : ""}${e.links.map((l) => `\n${l.kind}: ${l.title}`).join("")}`)}><span class="tm">${esc(e.start)}</span> ${esc(e.title)}${evLinks(e)}</div>`;
					})
					.join("")}
			</div>
			${runsHtmlBars}
			${showNow ? `<div class="now" style="top:${hy(y(nowMin))}"><span>${hm(now)}</span></div>` : ""}
		</div></div></div>
		${
			plan.events.length
				? `<div class="legend">${EV_KINDS.filter((k) => placed.some((e) => eventKind(e.title, projects) === k.key))
						.map((k) => `<span class="k-${k.key}">${k.label}</span>`)
						.join("")}<span class="pending">未回答</span></div>`
				: past ? "" : '<p class="none">予定なし（calendar/upcoming.md）</p>'
		}
		${runsLegend}
		${allSugs.length ? `<div class="legend sug-legend"><label><input type="checkbox" data-sugshow${sugPrefs.show ? " checked" : ""}> カレンダーの提案を表示</label>${sugHidden ? `<button class="link" type="button" data-sugrestore>非表示 ${sugHidden} 件を戻す</button>` : ""}</div>` : ""}
	</div>`;
}

// ───────── 実行状況（mgr / sub mgr / worker） ─────────

let workers: WorkerInfo[] = [];

const ago = (t: number) => {
	const m = Math.round((Date.now() - t) / 60000);
	return m < 1 ? "今" : m < 60 ? `${m} 分前` : `${Math.round(m / 60)} 時間前`;
};
const WSTATE: Record<WorkerInfo["state"], string> = { running: "作業中", done: "完了", stalled: "止まっている", failed: "失敗", killed: "止めた" };

// ───────── タブの 1 段下の worker の帯（今のタブの worker をチップで、ほかのタブは数のバッジ） ─────────
// 消える時機: 完了は 60 秒、失敗・止めたはそのタブを見て離れるまで（最大 30 分）、止まっているは 30 分。

const DONE_SHOW_MS = 60_000;
const END_SHOW_MS = 30 * 60_000;
/** タブを離れた時刻。これより前に終わった失敗・止めたは見たものとして消す */
const leftAt = new Map<string, number>();
/** 盤面の実行状況で目立たせている worker */
let workerFocus = "";
let workerFocusTimer = 0;
let stripKey = "";
let stripHtml = "";

function stripWorkers(termId: string, now: number): WorkerInfo[] {
	return workers
		.filter((w) => {
			if (w.termId !== termId) return false;
			const since = now - w.endedAt;
			if (w.state === "running") return true;
			if (w.state === "done") return since < DONE_SHOW_MS;
			if (w.state === "stalled") return since < END_SHOW_MS;
			return since < END_SHOW_MS && w.endedAt > (leftAt.get(termId) ?? 0);
		})
		.sort((a, b) => a.startedAt - b.startedAt);
}

const STRIP_ORDER: WorkerInfo["state"][] = ["failed", "killed", "stalled", "running", "done"];

/** ほかのタブに付ける「worker n」 */
function workerBadge(termId: string, now: number): string {
	const ws = stripWorkers(termId, now);
	if (!ws.length) return "";
	const worst = STRIP_ORDER.find((s) => ws.some((w) => w.state === s))!;
	const tip = STRIP_ORDER.map((s) => [s, ws.filter((w) => w.state === s).length] as const)
		.filter(([, n]) => n)
		.map(([s, n]) => `${WSTATE[s]} ${n}`)
		.join(" / ");
	return `<span class="wn ${worst}" title="worker ${esc(tip)}">worker ${ws.length}</span>`;
}

function renderStrip(now: number) {
	const ws = stripWorkers(currentId, now);
	const cur = terms.find((t) => t.id === currentId);
	// 上段は今のレイヤー（mgr / sub mgr / システム）のラベル。worker はその下に横並び
	const label = cur ? `<div class="wlayer"><span class="role">${ROLE[cur.kind]}</span>${cur.kind === "task" ? `<span class="label">${esc(cur.title)}</span>` : ""}</div>` : "";
	const chips = ws
		.map(
			(w) =>
				`<button class="wchip ${w.state}" type="button" data-wid="${esc(w.id)}" data-wterm="${esc(w.termId)}"><span class="wm"></span><span class="ty">${esc(w.type)}</span>${w.description ? `<span class="de">${esc(w.description)}</span>` : ""}</button>`,
		)
		.join("");
	const html = label + (chips ? `<div class="wchips">${chips}</div>` : "");
	// 中身が同じなら触らない（ホバー中の説明を消さない）
	if (stripHtml !== html) wstripEl.innerHTML = stripHtml = html;
	wstripEl.hidden = !html;
}

/** 表示中の帯・バッジの形。変わったときだけ描き直す */
function workersKey(now: number): string {
	return `${currentId}@${terms.map((t) => `${t.id}:${stripWorkers(t.id, now).map((w) => w.id + w.state).join(",")}`).join("|")}`;
}

const dur = (ms: number) => {
	const m = Math.max(0, Math.round(ms / 60000));
	return m < 1 ? "1 分未満" : m < 60 ? `${m} 分` : `${Math.floor(m / 60)} 時間 ${m % 60} 分`;
};

/** チップのホバー：経過時間と直近のツール */
function chipTip(w: WorkerInfo): string {
	const now = Date.now();
	const when =
		w.state === "running"
			? `${dur(now - w.startedAt)} 経過`
			: w.state === "stalled"
				? `${dur(now - w.updatedAt)} 更新なし（${dur(w.updatedAt - w.startedAt)} 動いた）`
				: `${dur(w.endedAt - w.startedAt)} で${WSTATE[w.state]}（${ago(w.endedAt)}）`;
	return [
		`${w.type}：${WSTATE[w.state]}`,
		w.description,
		when,
		w.lastTool ? `直近のツール: ${toolName(w.lastTool)}` : "",
		"押すと盤面の実行状況で示す",
	]
		.filter(Boolean)
		.join("\n");
}

wstripEl.addEventListener("mouseover", (e) => {
	const c = (e.target as HTMLElement).closest<HTMLElement>("[data-wid]");
	const w = c && workers.find((x) => x.id === c.dataset.wid);
	if (c && w) c.title = chipTip(w);
});
wstripEl.addEventListener("click", (e) => {
	const c = (e.target as HTMLElement).closest<HTMLElement>("[data-wid]");
	if (c) void focusWorker(c.dataset.wterm!, c.dataset.wid!);
});

/** 親タブに切り替え、盤面の実行状況でその worker を目立たせる */
async function focusWorker(termId: string, id: string) {
	if (termId !== currentId) await showTerm(termId);
	if (current) closeDoc();
	workerFocus = id;
	openRun(termId);
	folded.delete("runs");
	store("folded", JSON.stringify([...folded]));
	renderBoard();
	boardEl.querySelector(".runs .w.hl")?.scrollIntoView({ block: "center", behavior: "smooth" });
	clearTimeout(workerFocusTimer);
	workerFocusTimer = window.setTimeout(() => {
		workerFocus = "";
		boardEl.querySelectorAll(".runs .w.hl").forEach((el) => el.classList.remove("hl"));
	}, 4000);
}

// 完了・止まっているの消える時機に合わせて見直す（変わったときだけ描き直す）
setInterval(() => {
	if (workersKey(Date.now()) !== stripKey) renderTabs();
}, 5000);

let links: Record<string, LinkInfo[]> = {};

/** vault 内は vault 相対、ホーム配下は ~/ で短く */
function shortPath(abs: string): string {
	const root = state ? state.managerDir.replace(/\/[^/]+$/, "") : "";
	if (root && abs.startsWith(root + "/")) return abs.slice(root.length + 1);
	return abs.replace(/^\/Users\/[^/]+/, "~");
}

function linksHtml(list: LinkInfo[] | undefined): string {
	if (!list?.length) return "";
	return `<ul class="lks">${list
		.slice(0, 8)
		.map((l) => {
			const sub = l.kind === "url" ? l.target.replace(/^https?:\/\//, "") : shortPath(l.target);
			return `<li class="lk ${l.kind}"><button class="link" type="button" data-lk="${l.kind}" data-target="${esc(l.target)}" title="${esc(l.target)}"><span class="via">${esc(l.via)}</span><span class="nm">${esc(l.label)}</span>${l.title && l.title !== l.label ? `<span class="ti">${esc(l.title)}</span>` : ""}</button><span class="pt">${esc(sub)}</span></li>`;
		})
		.join("")}</ul>`;
}

const ROLE: Record<TermInfo["kind"], string> = { main: "mgr", system: "システム", self: "自己改善", task: "sub mgr" };
const ACT_LABEL: Record<ActivitySpan["label"], string> = { task: "タスク", related: "関連の仕事", off: "関係ないこと", idle: "離席" };

// 各セッションの行は、会話が続いている間は開き、途切れたら畳む（判定と開閉の規則は runs-fold.ts）。
// 手で開閉したものは、次に判定が変わるまで自動では戻さない。状態は localStorage の runsFold / runsBusyAt に保つ。
let runFold = parseRunFold(load("runsFold"));
let lastBusyAt = parseBusyAt(load("runsBusyAt"));
let busyNow = new Set<string>();
/** 最後に描いた判定（期限切れで判定が変わったら描き直すため） */
let runsActiveKey = "";

function trackBusy() {
	({ lastBusyAt, busy: busyNow } = noteBusy(lastBusyAt, busyNow, terms, Date.now()));
	store("runsBusyAt", serializeBusyAt(lastBusyAt, terms.map((t) => t.id)));
}

function runActiveFlags(now: number): { key: string; active: boolean }[] {
	return terms.map((t) => ({
		key: t.id,
		active: isRunActive(
			{ running: t.running, busy: t.active, lastBusyAt: lastBusyAt.get(t.id) ?? 0, workerRunning: workers.some((w) => w.termId === t.id && w.state === "running") },
			now,
		),
	}));
}
const activeKey = (flags: { key: string; active: boolean }[]) => flags.map((f) => `${f.key}:${f.active ? 1 : 0}`).join(",");

function reconcileRuns(now: number) {
	const flags = runActiveFlags(now);
	runsActiveKey = activeKey(flags);
	if (!terms.length) return; // セッションがまだ届いていなければ、保存した開閉を消さない
	runFold = reconcileRunFold(runFold, flags);
	store("runsFold", serializeRunFold(runFold));
}

function runToggleHtml(key: string, title: string, open: boolean, has: boolean): string {
	if (!has) return '<span class="gtw" aria-hidden="true"></span>';
	return `<button class="gtw" type="button" data-rfold="${esc(key)}" aria-expanded="${open}" aria-label="${esc(`${title} の中身を${open ? "畳む" : "開く"}`)}">${open ? "▾" : "▸"}</button>`;
}

/** 手で開閉する（描き直さないので、押したボタンのフォーカスが残る） */
function toggleRun(key: string) {
	setRun(key, !(runFold.get(key)?.open ?? true));
}

/** worker の帯から来たときは、手で開いたのと同じ扱いで開く */
function openRun(key: string) {
	setRun(key, true);
}

function setRun(key: string, open: boolean) {
	runFold = setRunOpen(runFold, key, open);
	store("runsFold", serializeRunFold(runFold));
	const li = boardEl.querySelector<HTMLElement>(`.runs > li[data-rkey="${CSS.escape(key)}"]`);
	if (!li) return;
	li.classList.toggle("rfolded", !open);
	resyncBoard();
	const b = li.querySelector<HTMLButtonElement>(":scope > [data-rfold]");
	if (!b) return;
	b.setAttribute("aria-expanded", String(open));
	b.textContent = open ? "▾" : "▸";
	b.setAttribute("aria-label", (b.getAttribute("aria-label") ?? "").replace(/(畳む|開く)$/, open ? "畳む" : "開く"));
}

// 最後の出力から RUN_ACTIVE_MS が過ぎても知らせは来ないので、30 秒ごとに判定を見直し、変わったときだけ描き直す
setInterval(() => {
	if (activeKey(runActiveFlags(Date.now())) !== runsActiveKey) renderBoard();
}, 30_000);

/** 活動の記録：今日の全区間（新しいものが上。多いときは枠の中でスクロール） */
function activityLine(list: ActivitySpan[]): string {
	if (!list.length) return "";
	const rows = [...list]
		.reverse()
		.map((a) => {
			const what = [a.task, a.app, a.summary].filter(Boolean).join(" · ");
			return `<p class="act"><span class="tm">${esc(a.from)}–${esc(a.to)}</span><span class="lb lb-${esc(a.label)}">${esc(ACT_LABEL[a.label] ?? a.label)}</span><span class="sm" title="${esc(what)}">${esc(what)}</span></p>`;
		})
		.join("");
	return `<div class="acts"><h3>活動<span class="n">${list.length}</span></h3><div class="acts-list">${rows}</div></div>`;
}

function runsHtml(s: VaultState): string {
	reconcileRuns(Date.now());
	const shown = workers.filter((w) => w.state !== "done" || Date.now() - w.updatedAt < 2 * 60 * 60 * 1000);
	const items = terms
		.map((t) => {
			const all = shown.filter((w) => w.termId === t.id);
			// 帯のチップから来た worker は 7 件目より後でも出す
			const ws = all.slice(0, 6);
			const hl = workerFocus && !ws.some((w) => w.id === workerFocus) ? all.find((w) => w.id === workerFocus) : undefined;
			if (hl) ws.push(hl);
			const own = links[t.id];
			if (t.kind !== "task" && !ws.length && !t.active && !own?.length) return "";
			const st = t.active ? "作業中" : !t.running ? "休止" : t.unread ? "返事あり" : "待機";
			const open = runFold.get(t.id)?.open ?? true;
			const name = t.kind === "main" ? "全体" : t.title;
			const nl = Math.min(own?.length ?? 0, 8);
			const sum = [ws.length ? `worker ${ws.length}` : "", nl ? `ファイル・URL ${nl}` : ""].filter(Boolean).join(" · ");
			return `<li class="run ${runKindClass(t.kind)}${open ? "" : " rfolded"}" data-rkey="${esc(t.id)}">
				${runToggleHtml(t.id, name, open, !!sum)}<span class="role">${ROLE[t.kind]}</span><button class="link" type="button" data-term="${esc(t.id)}">${esc(name)}</button>
				<span class="rsum">${esc(sum)}</span><span class="st ${t.active ? "busy" : ""}">${st}</span>
				${linksHtml(own)}
				${
					ws.length
						? `<ul class="ws">${ws
								.map(
									(w) =>
										`<li class="w ${w.state}${w.id === workerFocus ? " hl" : ""}" data-wid="${esc(w.id)}"><div class="wh"><span class="role">worker</span><span class="ty">${esc(w.type)}</span><span class="de">${esc(w.description)}</span><span class="st">${WSTATE[w.state]}${w.state === "running" && w.lastTool ? ` · ${esc(toolName(w.lastTool))}` : ` · ${ago(w.updatedAt)}`}</span></div>${linksHtml(links[`worker:${w.id}`])}</li>`,
								)
								.join("")}</ul>`
						: ""
				}
			</li>`;
		})
		.filter(Boolean)
		.join("");
	return `<section class="lowcard ${foldCls("runs")}" data-key="runs"><h2 data-fold="runs">実行状況</h2><div class="fold-body">${activityLine(s.activities)}${items ? `<ul class="runs">${items}</ul>` : '<p class="none">動いている sub mgr・worker はない</p>'}</div></section>`;
}

/** 実行状況のリンク：md はアプリ内のタブ、ほかのファイルは既定のアプリ、URL はブラウザ */
function openLink(kind: string, target: string) {
	if (kind === "url") return void api.openExternal({ url: target });
	if (/\.md$/i.test(target)) return void openDoc(target);
	void api.openPath({ path: target }).then((r) => !r.ok && toast(`開けなかった: ${target}`));
}

function toolName(name: string): string {
	return name.replace(/^mcp__(claude_ai_)?[^_]*?__/, "").replace(/^GAIA_[A-Za-z_]+?_MCP__/, "");
}

/** ブリーフと「動いているもの」のカード（実行状況は runsHtml） */
function lowerHtml(s: VaultState): { brief: string; running: string } {
	const brief = s.briefs.find((b) => b.name === s.today);
	const jobs = s.jobs.filter((j) => fm(j, "enabled") !== "false");
	const slack = s.docs.find((x) => x.path === "slack/index.md");
	const link = (path: string, label: string, sub: string) =>
		`<li><button class="link" type="button" data-open="${esc(path)}">${esc(label)}</button><span>${esc(sub)}</span></li>`;
	const briefCard = `<section class="lowcard brief ${foldCls("brief")}" data-key="brief">
			<h2 data-fold="brief">今日のブリーフ${brief ? `<button class="link" type="button" data-open="${esc(brief.path)}">全文</button>` : ""}</h2>
			<div class="fold-body">${
				`<div class="brief-body">${timelineHtml(s)}${
					brief && briefDoc?.path === brief.path
						? `<div class="excerpt md">${md(briefExcerpt(briefDoc.body))}</div>`
						: `<p class="none">ブリーフはまだない。<button class="link" type="button" data-run="/gm">朝ブリーフを作る</button></p>`
				}</div>`
			}</div>
		</section>`;
	const runningCard = `<section class="lowcard ${foldCls("running")}" data-key="running">
			<h2 data-fold="running">動いているもの</h2>
			<div class="fold-body">
			<ul class="facts-list">
				${slack ? link("slack/index.md", "Slack", slack.summary) : ""}
				${link("inbox.md", "inbox", `未振り分け ${s.inboxCount} 件`)}
				${jobs.map((j) => link(j.path, titleOf(j), `${fm(j, "time")} ${fm(j, "days")}`.trim())).join("")}
				${link("goals.md", "目標", "四半期の目標と PJ")}
			</ul>
			${
				s.briefs.length > 1
					? `<h3>前のブリーフ</h3><p class="older">${s.briefs
							.filter((b) => b.name !== s.today)
							.slice(0, 5)
							.map((b) => `<button class="link" type="button" data-open="${esc(b.path)}">${esc(md5(b.name))}</button>`)
							.join("")}</p>`
					: ""
			}
			</div>
		</section>`;
	return { brief: briefCard, running: runningCard };
}

function briefExcerpt(body: string): string {
	const lines = body.split("\n");
	const start = Math.max(0, lines.findIndex((l) => /^##\s/.test(l)));
	return lines.slice(start, start + 14).join("\n");
}

// ───────── 折りたたみ（見出しを押す。状態は次回も保つ） ─────────

const folded = new Set<string>(parseFolded(load("folded")));
// 既定で畳むカード（初回だけ畳んだ状態にする。人が開いたあとは保たれた状態に従う）
if (load("foldedInit") !== "1") {
	folded.add("selfmgr");
	store("folded", JSON.stringify([...folded]));
	store("foldedInit", "1");
}
function parseFolded(raw: string | null): string[] {
	try {
		const v = JSON.parse(raw ?? "[]") as unknown;
		return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
	} catch {
		return [];
	}
}
function foldCls(key: string) {
	return `fold${folded.has(key) ? " folded" : ""}`;
}

/** worker の model / effort を選んだら定義ファイルに保存する */
boardEl.addEventListener("change", async (e) => {
	const t = e.target as HTMLElement;
	const rowEl = t.closest<HTMLElement>(".agw[data-ag-file]");
	if (!(t instanceof HTMLSelectElement) || !rowEl) return;
	const model = rowEl.querySelector<HTMLSelectElement>("[data-ag-model]")!.value;
	const effort = rowEl.querySelector<HTMLSelectElement>("[data-ag-effort]")!.value;
	const file = rowEl.dataset.agFile!;
	rowEl.querySelectorAll("select").forEach((x) => (x.disabled = true));
	let r: { ok: boolean; error?: string; mtime?: number };
	try {
		r = await api.saveAgent({ file, model, effort, mtime: Number(rowEl.dataset.agMtime) });
	} catch (err) {
		r = { ok: false, error: String(err) };
	}
	rowEl.querySelectorAll("select").forEach((x) => (x.disabled = false));
	if (r.ok) {
		if (r.mtime) rowEl.dataset.agMtime = String(r.mtime);
		toast(`${file.replace(/\.md$/, "")} を保存（model ${model}、effort ${effort || "未指定"}）。次に起動する worker から有効`);
	} else {
		toast(`保存できなかった: ${r.error ?? "不明"}`);
		renderBoard(); // 画面を保存済みの値に戻す
	}
});

boardEl.addEventListener("click", (e) => {
	const t = e.target as HTMLElement;
	const fold = t.closest<HTMLElement>("[data-fold]");
	if (fold && !t.closest("button, a, label, input")) {
		const key = fold.dataset.fold!;
		if (folded.has(key)) folded.delete(key);
		else folded.add(key);
		store("folded", JSON.stringify([...folded]));
		fold.parentElement?.classList.toggle("folded", folded.has(key));
		// 開閉は「内容に合わせて詰める・伸ばす」操作。その行に手で固定した高さがあれば解く（固定のままだとカードが閉じ込められて大きさが変わらない）
		const row = fold.parentElement?.parentElement;
		const rk = row ? rowKey([...row.children].filter((x) => x.matches("section[data-key]")).map((x) => (x as HTMLElement).dataset["key"]!)) : "";
		const cleared = clearHeight(boardHeights, rk);
		if (cleared !== boardHeights) {
			boardHeights = cleared;
			saveBoard();
			renderBoard();
			return;
		}
		resyncBoard(); // 開閉で内容高が変わるので、行の自動高さとタイムラインの縮尺を測り直す
		return;
	}
	const wt = t.closest<HTMLElement>("[data-wbs-toggle]");
	if (wt) return toggleWbs(wt.dataset.wbsToggle!);
	const rt = t.closest<HTMLElement>("[data-rfold]");
	if (rt) return toggleRun(rt.dataset.rfold!);
	const ask = t.closest<HTMLElement>("[data-ask]");
	if (ask) return talkAbout(ask.dataset.ask!);
	const deep = t.closest<HTMLElement>("[data-deep]");
	if (deep) return openTaskTerm(deep.dataset.deep!);
	const lk = t.closest<HTMLElement>("[data-lk]");
	if (lk) return openLink(lk.dataset.lk!, lk.dataset.target!);
	const term = t.closest<HTMLElement>("[data-term]");
	if (term) return void showTerm(term.dataset.term!);
	const ideas = t.closest<HTMLElement>("[data-ideas]");
	if (ideas) return showIdeasOf(ideas.dataset.ideas!);
	const run = t.closest<HTMLElement>("[data-run]");
	if (run) return void showTerm("main").then(() => typeLine(run.dataset.run!));
	const open = t.closest<HTMLElement>("[data-open]");
	if (open) openDoc(open.dataset.open!);
});

// ───────── ノート（ダッシュボードとタブで切り替える） ─────────

type DocTab = { path: string; label: string; scroll: number };
let docTabs: DocTab[] = [];
const boardTabsEl = $("board-tabs");
const isVaultPath = (p: string) => !p.startsWith("/");

async function openDoc(path: string, keepScroll = false) {
	if (path === IDEAS_TAB) return openIdeasTab();
	if (path === PEOPLE_TAB) return openPeopleTab();
	if (path === SHEET_TAB) return openSheet();
	const doc = await api.readDoc({ path });
	if (!doc) return toast(`開けなかった: ${path}`);
	rememberScroll();
	let tab = docTabs.find((t) => t.path === doc.path);
	const reopen = !!tab;
	if (!tab) {
		tab = { path: doc.path, label: docLabel(doc.path), scroll: 0 };
		docTabs.push(tab);
	}
	const sameDoc = current?.path === doc.path;
	current = doc;
	readerEl.hidden = false;
	readerScroll.hidden = false;
	sheetTabEl.hidden = true;
	peopleTab.setVisible(false);
	ideasTab.setVisible(false);
	readerPath.textContent = isVaultPath(doc.path) ? doc.path : shortPath(doc.path);
	$("open-obsidian").textContent = isVaultPath(doc.path) ? "Obsidian で開く" : "既定のアプリで開く";
	const today = state?.today ?? "";
	propsEl.innerHTML = Object.entries(doc.fm)
		.filter(([k, v]) => v !== "" && !["permalink", "title"].includes(k))
		.map(([k, v]) => {
			const hot = k === "due" && v <= today && !["done", "dropped", "完了"].includes(doc.fm["status"] ?? "");
			return `<dt>${esc(k)}</dt><dd class="${hot ? "hot" : ""}">${esc(v)}</dd>`;
		})
		.join("");
	docEl.innerHTML = md(doc.body);
	readerScroll.scrollTop = keepScroll && sameDoc ? tab.scroll : reopen ? tab.scroll : 0;
	renderDocTabs();
}

// ───────── 「シート」タブ（sheet-preview のハブを iframe で出す。起動はしない） ─────────

/** ハブの状態（bun 側が ping する。views:// からは CORS で読めないので画面側では確かめない） */
async function sheetState(): Promise<SheetState> {
	try {
		return (await api.sheetHub({})).state;
	} catch {
		return "down";
	}
}

async function openSheet() {
	rememberScroll();
	if (!docTabs.some((t) => t.path === SHEET_TAB)) docTabs.push({ path: SHEET_TAB, label: SHEET_LABEL, scroll: 0 });
	current = { path: SHEET_TAB, fm: {}, body: "", mtime: 0 };
	readerEl.hidden = false;
	readerScroll.hidden = true;
	sheetTabEl.hidden = false;
	peopleTab.setVisible(false);
	ideasTab.setVisible(false);
	$("talk-about").hidden = true;
	$("open-obsidian").hidden = true;
	readerPath.textContent = "シート（sheet-preview のハブ。読み取りタブ）";
	renderDocTabs();
	sheetTabEl.innerHTML = "";
	const alive = await sheetState();
	if (current?.path !== SHEET_TAB) return; // 確認中に別のタブへ移った
	sheetTabEl.innerHTML = sheetHtml(alive);
}
sheetTabEl.addEventListener("click", (e) => {
	if ((e.target as HTMLElement).closest("[data-sheet-recheck]")) void openSheet();
});

function rememberScroll() {
	const tab = current && docTabs.find((t) => t.path === current!.path);
	if (tab) tab.scroll = readerScroll.scrollTop;
}

/** ダッシュボードに戻る（タブは残す） */
function closeDoc() {
	rememberScroll();
	current = null;
	readerEl.hidden = true;
	peopleTab.setVisible(false);
	ideasTab.setVisible(false);
	renderDocTabs();
}

async function closeDocTab(path: string) {
	const i = docTabs.findIndex((t) => t.path === path);
	if (i < 0) return;
	docTabs.splice(i, 1);
	if (current?.path !== path) return renderDocTabs();
	current = null;
	const next = docTabs[i] ?? docTabs[i - 1];
	if (next) await openDoc(next.path);
	else closeDoc();
}

// md のタブをダッシュボードへドラッグすると md カードになる（落とし先は drop.ts → dropMd）。元のタブは残る
boardTabsEl.addEventListener("dragstart", (e) => {
	const b = (e.target as HTMLElement).closest<HTMLElement>("[data-btab]");
	const path = b?.dataset["btab"];
	if (!path || !isMdTabPath(path) || !state || !e.dataTransfer) return;
	const abs = absDocPath(state.managerDir, path);
	e.dataTransfer.setData("text/plain", abs);
	e.dataTransfer.setData("text/uri-list", `file://${abs.split("/").map(encodeURIComponent).join("/")}`);
	e.dataTransfer.effectAllowed = "copy";
});

function renderDocTabs() {
	boardTabsEl.innerHTML =
		`<button class="btab" type="button" data-btab="" aria-current="${current === null}">ダッシュボード</button>` +
		`<button class="btab btab-sheet" type="button" data-btab="${SHEET_TAB}" aria-current="${current?.path === SHEET_TAB}" title="スプレッドシートのプレビュー（sheet-preview のハブ）">${SHEET_LABEL}</button>` +
		dynamicDocTabs(docTabs)
			.map(
				(t) =>
					`<button class="btab" type="button"${isMdTabPath(t.path) ? ' draggable="true"' : ""} data-btab="${esc(t.path)}" aria-current="${current?.path === t.path}" title="${esc(t.path)}"><span class="label">${esc(t.label)}</span><span class="x" data-bclose="${esc(t.path)}" title="閉じる">×</span></button>`,
			)
			.join("") +
	(docTabs.some((t) => t.path === IDEAS_TAB) ? "" : `<button class="btab gopen" type="button" data-btab="${IDEAS_TAB}" title="思いつき（ideas/）を表とグラフで見る">${IDEAS_LABEL}</button>`) +
		(docTabs.some((t) => t.path === PEOPLE_TAB) ? "" : `<button class="btab gopen" type="button" data-btab="${PEOPLE_TAB}" title="関係者の人物と、プロジェクトでの指揮命令系統・関係をグラフと表で見る">${PEOPLE_LABEL}</button>`);
}
boardTabsEl.addEventListener("click", (e) => {
	const el = e.target as HTMLElement;
	const close = el.closest<HTMLElement>("[data-bclose]");
	if (close) return void closeDocTab(close.dataset.bclose!);
	const b = el.closest<HTMLElement>("[data-btab]");
	if (!b) return;
	if (b.dataset.btab) void openDoc(b.dataset.btab);
	else closeDoc();
});

$("reader-close").addEventListener("click", () => current && void closeDocTab(current.path));
$("talk-about").addEventListener("click", () => current && pasteQuote(current.path, "", firstLines(current)));
$("open-obsidian").addEventListener("click", () => {
	if (!current) return;
	if (isVaultPath(current.path)) void api.openInObsidian({ path: current.path });
	else void api.openPath({ path: current.path });
});
document.addEventListener("keydown", (e) => {
	if (e.key !== "Escape") return;
	if (!pinBtn.hidden) return hidePin();
	if (current && !stackEl.contains(document.activeElement)) closeDoc();
});
renderDocTabs();

function firstLines(doc: Doc): string {
	const keys = ["status", "ready", "next_action", "due"].filter((k) => doc.fm[k]);
	const head = keys.map((k) => `${k}: ${doc.fm[k]}`).join(" / ");
	return head || doc.body.trim().split("\n").find((l) => l.trim() && !l.startsWith("#"))?.slice(0, 120) || "";
}

// リンク（ノート共通）
document.addEventListener("click", (e) => {
	const a = (e.target as HTMLElement).closest<HTMLAnchorElement>("a");
	if (!a || stackEl.contains(a)) return;
	e.preventDefault();
	if (a.dataset.wiki) openDoc(a.dataset.wiki);
	else if (a.href && !a.href.startsWith("views://")) api.openExternal({ url: a.href });
});

// ───────── 選んだ文：ターミナルの入力欄に貼る ─────────

/** 参照をターミナルに貼る（送信はしない。続きを書いて Enter） */
function pasteQuote(path: string, heading: string, text: string) {
	const where = heading ? `${path} › ${heading}` : path;
	const quoted = text
		.split("\n")
		.map((l) => `> ${l}`)
		.join("\n");
	paste(`[参照] ${where}\n${quoted}\n`);
}

function talkAbout(path: string) {
	const it = state && [...state.tasks, ...state.messages, ...state.briefs, ...state.jobs, ...state.docs, ...state.ideas, ...state.research].find((i) => i.path === path);
	if (!it) return;
	const text = it.fm["next_action"] ? `next_action: ${it.fm["next_action"]}` : it.summary;
	// sub mgr がいればそこで話す
	const term = termOfTask(path);
	const go = term && term.id !== currentId ? showTerm(term.id) : Promise.resolve();
	void go.then(() => {
		pasteQuote(path, "", text);
	});
}

let pendingQuote: { path: string; heading: string; text: string } | null = null;
document.addEventListener("mouseup", (e) => {
	if ((e.target as HTMLElement).closest("#pin")) return;
	setTimeout(() => {
		const sel = window.getSelection();
		const text = sel?.toString().trim() ?? "";
		if (!sel || sel.isCollapsed || !text) return hidePin();
		const node = sel.anchorNode instanceof Element ? sel.anchorNode : sel.anchorNode?.parentElement;
		const inDoc = node?.closest("#doc");
		const inBrief = node?.closest(".brief .excerpt");
		const container = (inDoc ?? inBrief) as HTMLElement | null;
		if (!container) return hidePin();
		pendingQuote = {
			path: inDoc ? current?.path ?? "" : briefDoc?.path ?? "ブリーフ",
			heading: nearestHeading(node!, container),
			text: text.slice(0, 1200),
		};
		const r = sel.getRangeAt(0).getBoundingClientRect();
		pinBtn.hidden = false;
		const w = pinBtn.offsetWidth;
		pinBtn.style.left = `${Math.min(Math.max(8, r.right - w), window.innerWidth - w - 8)}px`;
		pinBtn.style.top = `${Math.min(r.bottom + 6, window.innerHeight - 40)}px`;
	}, 0);
});
function hidePin() {
	pinBtn.hidden = true;
	pendingQuote = null;
}
pinBtn.addEventListener("click", () => {
	if (pendingQuote) pasteQuote(pendingQuote.path, pendingQuote.heading, pendingQuote.text);
	window.getSelection()?.removeAllRanges();
	hidePin();
});

function nearestHeading(node: Element, container: HTMLElement): string {
	let el: Element | null = node;
	while (el && el.parentElement !== container) el = el.parentElement;
	for (let sib = el; sib; sib = sib.previousElementSibling) {
		if (/^H[1-4]$/.test(sib.tagName)) return `${"#".repeat(Number(sib.tagName[1]))} ${sib.textContent?.trim() ?? ""}`;
	}
	return "";
}

// ───────── ターミナル ─────────

type TV = { term: Terminal; fit: FitAddon; el: HTMLDivElement; attached: boolean };
const tvs = new Map<string, TV>();
const termOfTask = (path: string) => termForTask(terms, path);

const THEME = {
	background: "rgba(0, 0, 0, 0)", // ガラスのカード（.dock）を透かす

	foreground: "#e2e6dc",
	cursor: "#e2e6dc",
	cursorAccent: "#1b201c",
	selectionBackground: "#4f5c4a",
};

function ensureTV(id: string): TV {
	let tv = tvs.get(id);
	if (tv) return tv;
	const el = document.createElement("div");
	el.className = "term";
	el.hidden = true;
	stackEl.appendChild(el);
	const term = new Terminal({
		fontFamily: TERM_FONT,
		fontSize: termFontSize,
		lineHeight: 1.15,
		theme: THEME,
		allowTransparency: true,
		allowProposedApi: true,
		scrollback: 5000,
		macOptionIsMeta: true,
		cursorBlink: false,
	});
	const fit = new FitAddon();
	term.loadAddon(fit);
	term.loadAddon(new Unicode11Addon());
	term.unicode.activeVersion = "11";
	term.open(el);
	registerPathLinks(term, id, linkDeps(id));
	term.onData((data) => post.termInput({ id, data }));
	// Shift+Enter は改行（claude では Option+Enter と同じ ESC+CR）。
	// xterm は keydown のあと keypress でも Enter を送るので、Shift+Enter のイベントはすべて止め、送るのは keydown の 1 回だけにする。
	// 日本語入力の確定中（isComposing）は IME に任せる。
	term.attachCustomKeyEventHandler((e) => {
		if (e.key === "Enter" && e.shiftKey && !e.isComposing && !e.metaKey && !e.ctrlKey && !e.altKey) {
			if (e.type === "keydown") {
				e.preventDefault();
				post.termInput({ id, data: "\x1b\r" });
			}
			return false;
		}
		// 文字の大きさの操作と Ctrl+Tab（タブ切り替え）は端末に送らない（document 側で処理する）
		if (e.metaKey && (e.code === "Minus" || e.code === "Equal" || e.code === "Digit0")) return false;
		if (e.ctrlKey && e.key === "Tab") return false;
		if (e.metaKey && (e.code === "KeyW" || e.code === "BracketLeft" || e.code === "BracketRight")) return false;
		return true;
	});
	term.onResize(({ cols, rows }) => post.termResize({ id, cols, rows }));
	tv = { term, fit, el, attached: false };
	tvs.set(id, tv);
	return tv;
}

// ───────── ドッキングシェル（claude タブごとに 1 つ。ボタンで claude と切り替える。bun/shell.ts） ─────────
// claude とは別の RPC（shellOpen / shellInput / shellResize / shellData）で動かす。claude の入力中・出力中の判定には混ざらない。

type ShellTV = { term: Terminal; fit: FitAddon; el: HTMLDivElement; opened: boolean };
const shellTvs = new Map<string, ShellTV>();
/** シェルを前に出している claude タブ id */
const shellOn = new Set<string>();
/** File タブを前に出している claude タブ id（起点はそのタブの claude の cwd。bun/files.ts） */
const fileOn = new Set<string>();
const fileEl = document.createElement("div");
fileEl.hidden = true;
stackEl.appendChild(fileEl);
const fileTab = new FileTab(fileEl, api);

// ───────── mgr 専用 GUI（関係図）。mgr のタブだけが持ち、⌘J の先頭（GUI → Claude → Shell → File）。判定は mgr-gui-model.ts ─────────
let mgrClaude = load("mgrClaude") === "1"; // mgr で Claude（ターミナル）を選んでいる（既定は GUI）
let approvals: ApprovalEntry[] = [];
const mgrGuiEl = document.createElement("div");
mgrGuiEl.hidden = true;
stackEl.appendChild(mgrGuiEl);
const mgrGui = new MgrGui(mgrGuiEl, {
	answer: async (id, text, termId) => {
		const r = await api.askAnswer({ id, answer: text });
		if (!r.ok) toast(`回答できなかった: ${r.error ?? ""}`);
		else if (termId) handoffFlow[termId] = Date.now();
		return r.ok;
	},
	openTab: (termId) => {
		if (termId === "main") void setMode("claude");
		else void showTerm(termId);
	},
	sendMgr: (text) => {
		post.termInput({ id: "main", data: text });
		setTimeout(() => post.termInput({ id: "main", data: "\r" }), 60);
		toast("mgr に送った");
	},
	revoke: async (id) => {
		const r = await api.approvalRevoke({ id });
		void loadApprovals();
		return r.ok;
	},
});
/** 画面の表示（mgr = GUI / Claude / Shell / File、ほかのタブ = Claude / Shell / File） */
function modeOf(id: string): Mode {
	if (fileOn.has(id)) return "file";
	if (shellOn.has(id)) return "shell";
	return id === "main" && !mgrClaude ? "gui" : "claude";
}
async function loadApprovals() {
	try {
		approvals = await api.approvals({});
	} catch {
		approvals = [];
	}
	refreshGui();
}
/** GUI が見えているときだけ、いまの状態で描き直す */
function refreshGui() {
	if (mgrGuiEl.hidden || !state) return;
	const s = state;
	const progress: Record<string, number> = {};
	for (const r of wbsRows(s)) progress[r.t.path] = rowPlan(r.t, r.children, s.today, s.today, 1).progress;
	mgrGui.update({
		terms,
		workers,
		asks,
		jobs: s.jobs.map((j) => ({ name: j.name, title: fm(j, "title"), fm: j.fm })),
		tasks: s.tasks.map((t) => ({ path: t.path, name: t.name, fm: t.fm })),
		progress,
		now: new Date(),
		flow: handoffFlow,
		approvals,
	});
}
setInterval(() => {
	refreshGui();
}, 5000);
setInterval(() => !mgrGuiEl.hidden && void loadApprovals(), 30_000);

function ensureShellTV(id: string): ShellTV {
	let tv = shellTvs.get(id);
	if (tv) return tv;
	const el = document.createElement("div");
	el.className = "term shell";
	el.hidden = true;
	stackEl.appendChild(el);
	const term = new Terminal({
		fontFamily: TERM_FONT,
		fontSize: termFontSize,
		lineHeight: 1.15,
		theme: THEME,
		allowTransparency: true,
		allowProposedApi: true,
		scrollback: 1500,
		macOptionIsMeta: true,
		cursorBlink: false,
	});
	const fit = new FitAddon();
	term.loadAddon(fit);
	term.loadAddon(new Unicode11Addon());
	term.unicode.activeVersion = "11";
	term.open(el);
	registerPathLinks(term, id, linkDeps(id));
	term.onData((data) => post.shellInput({ id, data }));
	term.attachCustomKeyEventHandler((e) => {
		if (e.metaKey && (e.code === "Minus" || e.code === "Equal" || e.code === "Digit0" || e.code === "KeyJ")) return false;
		if (e.ctrlKey && e.key === "Tab") return false;
		if (e.metaKey && (e.code === "KeyW" || e.code === "BracketLeft" || e.code === "BracketRight")) return false;
		return true;
	});
	term.onResize(({ cols, rows }) => post.shellResize({ id, cols, rows }));
	tv = { term, fit, el, opened: false };
	shellTvs.set(id, tv);
	return tv;
}

/** 今のタブの表示（claude / シェル）を反映する。初めてシェルを出すときだけ起動を頼む */
async function applyMode() {
	const id = currentId;
	const mode = modeOf(id);
	const on = mode === "shell";
	const files = mode === "file";
	const gui = mode === "gui";
	for (const [tid, tv] of tvs) tv.el.hidden = files || on || gui || tid !== id;
	for (const [tid, tv] of shellTvs) tv.el.hidden = files || !on || tid !== id;
	fileEl.hidden = !files;
	mgrGuiEl.hidden = !gui;
	if (gui) {
		refreshGui();
		void loadApprovals();
	}
	if (!files) void fileTab.closeQuickLook();
	if (files) {
		await fileTab.show(id);
	} else if (on) {
		const tv = ensureShellTV(id);
		tv.el.hidden = false;
		fitCurrent();
		requestAnimationFrame(fitCurrent);
		if (!tv.opened) {
			tv.opened = true;
			const { buffer } = await api.shellOpen({ id, cols: tv.term.cols, rows: tv.term.rows });
			tv.term.reset();
			tv.term.write(buffer);
		}
		if (shellOn.has(id) && currentId === id) tv.term.focus();
	} else if (!gui) {
		const tv = tvs.get(id);
		if (tv) tv.el.hidden = false;
		fitCurrent();
		requestAnimationFrame(fitCurrent);
		tv?.term.focus();
	}
	renderModes();
}

/** persist=false は、貼り付けなどでターミナルを見せるための一時的な切り替え（mgr の既定の GUI を覚え直さない） */
function setMode(mode: Mode, persist = true): Promise<void> {
	shellOn.delete(currentId);
	fileOn.delete(currentId);
	if (mode === "shell") shellOn.add(currentId);
	if (mode === "file") fileOn.add(currentId);
	if (currentId === "main" && persist && (mode === "gui" || mode === "claude")) {
		mgrClaude = mode === "claude";
		store("mgrClaude", mgrClaude ? "1" : "0");
	}
	if (currentId === "main" && !persist && mode === "claude") mgrClaude = true;
	if (mode === "gui" && currentId !== "main") return setMode("claude", persist);
	return applyMode();
}

/** ターミナルのパスを Cmd+クリック: File タブへ切り替え、そのディレクトリ（ファイルなら親）で選択して見せる */
function openPathInFileTab(id: string, path: string) {
	if (id !== currentId) return;
	void setMode("file").then(() => fileTab.go(path));
}
const linkDeps = (id: string) => ({ probe: api.filesProbe, open: (p: string) => openPathInFileTab(id, p) });
function setShell(on: boolean) {
	void setMode(on ? "shell" : "claude");
}

function renderModes() {
	const m = modeOf(currentId);
	const on = m === "shell";
	const files = m === "file";
	const hasGui = currentId === "main";
	modesEl.innerHTML =
		(hasGui ? `<button type="button" class="mode" data-mode="gui" aria-current="${m === "gui"}" title="関係図（mgr 専用。⌘J で GUI → Claude → Shell → File の順に切り替え）">GUI</button>` : "") +
		`<button type="button" class="mode" data-mode="claude" aria-current="${m === "claude"}" title="Claude（⌘J で次へ）">Claude</button>` +
		`<button type="button" class="mode" data-mode="shell" aria-current="${on}" title="このタブの Shell（⌘J で次へ）">Shell</button>` +
		`<button type="button" class="mode" data-mode="file" aria-current="${files}" title="claude の cwd 起点のファイル一覧（⌘J で次へ。Space でプレビュー）">File</button>`;
}
modesEl.addEventListener("click", (e) => {
	const b = (e.target as HTMLElement).closest<HTMLElement>("[data-mode]");
	if (b) void setMode(b.dataset.mode as Mode);
});

async function showTerm(id: string) {
	if (!terms.some((t) => t.id === id)) return;
	if (id !== currentId) leftAt.set(currentId, Date.now());
	currentId = id;
	const tv = ensureTV(id);
	await applyMode();
	if (!tv.attached) {
		const { buffer } = await api.attach({ id, cols: tv.term.cols, rows: tv.term.rows });
		tv.term.reset();
		tv.term.write(buffer);
		tv.attached = true;
	}
	post.termFocus({ id });
	if (modeOf(id) === "claude") tv.term.focus();
	if (id !== "main") setVtabs(false, false); // sub mgr のタブを開いたときは、戻れるように縦タブを出す（覚えない）
	renderTabs();
	renderFoot();
	renderBoard();
}

function onTermData(id: string, data: string) {
	const tv = tvs.get(id);
	if (tv?.attached) tv.term.write(data);
	mirrors.get(id)?.term.write(data); // ダッシュボードの読み取りミラーにも流す
}

function paste(text: string) {
	if (modeOf(currentId) !== "claude") void setMode("claude", false); // claude に貼る
	const tv = tvs.get(currentId);
	if (!tv) return;
	tv.term.paste(text);
	tv.term.focus();
}

/** 1 行打って Enter（スラッシュコマンド用） */
function typeLine(text: string) {
	if (modeOf(currentId) !== "claude") void setMode("claude", false);
	post.termInput({ id: currentId, data: text });
	setTimeout(() => post.termInput({ id: currentId, data: "\r" }), 60);
	tvs.get(currentId)?.term.focus();
}

/** 今のターミナルを枠に合わせ直す（隠れているタブは showTerm で表示するときに合わせる） */
function fitCurrent() {
	const tv = shellOn.has(currentId) ? shellTvs.get(currentId) : tvs.get(currentId);
	// 寸法 0（畳んでいる・レイアウト確定前）で fit すると行数が 1〜2 になって表示が崩れるので何もしない
	if (tv && !tv.el.hidden && stackEl.clientWidth > 0 && stackEl.clientHeight > 20) tv.fit.fit();
}
// 境界のドラッグ・配置の切り替え・ウィンドウの大きさの変化はすべてここで拾う
new ResizeObserver(() => fitCurrent()).observe(stackEl);

// ───────── 文字の大きさ（⌘- で小さく、⌘⇧- で大きく、⌘0 で戻す） ─────────
// 最後に触った側（ダッシュボード / ターミナル）に効く。

const boardMain = document.querySelector<HTMLElement>(".board")!;
const ZOOMS = [0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.35, 1.5, 1.7];
let boardZoom = Number(load("boardZoom")) || 1;
let lastArea: "board" | "term" = "term";

document.addEventListener("pointerdown", (e) => {
	const t = e.target as HTMLElement;
	if (boardMain.contains(t)) lastArea = "board";
	else if (t.closest(".dock")) lastArea = "term";
	appEl.dataset.focus = lastArea;
}, true);
document.addEventListener("focusin", (e) => {
	if (stackEl.contains(e.target as Node)) lastArea = "term";
	appEl.dataset.focus = lastArea;
});

function applyBoardZoom() {
	// zoom は WebKit で効き、レイアウトごと拡大縮小する（transform と違って崩れない）
	(boardMain.style as CSSStyleDeclaration & { zoom: string }).zoom = String(boardZoom);
	// iframe（シートタブ）は zoom の分だけ表示領域が縮む（0.8 倍なら 80%）。逆数の zoom を CSS 変数で渡して打ち消す
	boardMain.style.setProperty("--board-zoom", String(boardZoom));
}

function setBoardZoom(step: number | "reset") {
	if (step === "reset") boardZoom = 1;
	else {
		const i = ZOOMS.findIndex((z) => z >= boardZoom - 0.001);
		const next = ZOOMS[Math.min(Math.max((i < 0 ? ZOOMS.length - 1 : i) + step, 0), ZOOMS.length - 1)]!;
		boardZoom = next;
	}
	store("boardZoom", String(boardZoom));
	applyBoardZoom();
	toast(`ダッシュボード ${Math.round(boardZoom * 100)}%`);
}
applyBoardZoom();

function setTermFont(size: number) {
	termFontSize = Math.min(Math.max(size, 8), 24);
	store("termFontSize", String(termFontSize));
	for (const tv of tvs.values()) tv.term.options.fontSize = termFontSize;
	for (const tv of shellTvs.values()) tv.term.options.fontSize = termFontSize;
	const tv = shellOn.has(currentId) ? shellTvs.get(currentId) : tvs.get(currentId);
	if (tv && !tv.el.hidden) tv.fit.fit();
	toast(`ターミナルの文字 ${termFontSize}px`);
}

// ───────── キー操作 ─────────
//   Ctrl+Tab / Ctrl+Shift+Tab : いまの側（ダッシュボード / ターミナル）のタブを次へ / 前へ
//   ⌘W                        : ダッシュボード側で開いているノートのタブを閉じる
//   ⌘[ / ⌘]                   : ダッシュボード（ノート）/ ターミナルにフォーカスを移す

function focusArea(area: "board" | "term") {
	lastArea = area;
	appEl.dataset.focus = area;
	if (area === "term") {
		if (modeOf(currentId) === "gui") return void mgrGuiEl.querySelector<HTMLInputElement>(".mg-ci")?.focus();
		(shellOn.has(currentId) ? shellTvs : tvs).get(currentId)?.term.focus();
		return;
	}
	(document.activeElement as HTMLElement | null)?.blur();
	(current ? readerScroll : boardEl).focus({ preventScroll: true });
}

function cycleBoardTab(dir: 1 | -1) {
	const tabs = ["", ...docTabs.map((t) => t.path)];
	if (tabs.length < 2) return;
	const i = tabs.indexOf(current?.path ?? "");
	const next = tabs[(i + dir + tabs.length) % tabs.length]!;
	if (next) void openDoc(next).then(() => focusArea("board"));
	else {
		closeDoc();
		focusArea("board");
	}
}

function cycleTerm(dir: 1 | -1) {
	if (terms.length < 2) return;
	const i = terms.findIndex((t) => t.id === currentId);
	void showTerm(terms[(i + dir + terms.length) % terms.length]!.id);
}

document.addEventListener(
	"keydown",
	(e) => {
		if (e.altKey) return;
		const ctrlTab = e.ctrlKey && !e.metaKey && e.key === "Tab";
		const cmd = e.metaKey && !e.ctrlKey;
		if (ctrlTab) {
			if (lastArea === "board") cycleBoardTab(e.shiftKey ? -1 : 1);
			else cycleTerm(e.shiftKey ? -1 : 1);
		} else if (cmd && !e.shiftKey && e.code === "KeyW") {
			if (lastArea === "board" && current) void closeDocTab(current.path).then(() => focusArea("board"));
			// ターミナル側では何もしない（ウィンドウや sub mgr を誤って閉じない）
		} else if (cmd && !e.shiftKey && e.code === "BracketLeft") {
			focusArea("board");
		} else if (cmd && !e.shiftKey && e.code === "BracketRight") {
			focusArea("term");
		} else if (cmd && !e.shiftKey && e.code === "KeyJ") {
			void setMode(nextMode(modeOf(currentId), currentId === "main"));
		} else return;
		e.preventDefault();
		e.stopPropagation();
	},
	true,
);

document.addEventListener(
	"keydown",
	(e) => {
		if (!e.metaKey || e.altKey || e.ctrlKey) return;
		const board = lastArea === "board";
		// シートタブを見ているときは、盤面ではなくシートの文字を拡縮する（ハブ側が倍率を持つ。iframe にフォーカスがあるときはハブ側のキー処理が受ける）
		const sheetStep = sheetZoomStep(e);
		const sheetFrame = readerEl.querySelector<HTMLIFrameElement>(".sheet-frame");
		if (board && sheetStep !== null && current?.path === SHEET_TAB && sheetFrame?.contentWindow) {
			sheetFrame.contentWindow.postMessage(sheetZoomMessage(sheetStep), "http://localhost:8765");
			e.preventDefault();
			e.stopPropagation();
			return;
		}
		if (e.code === "Minus") board ? setBoardZoom(e.shiftKey ? 1 : -1) : setTermFont(termFontSize + (e.shiftKey ? 1 : -1));
		else if (e.code === "Equal") board ? setBoardZoom(1) : setTermFont(termFontSize + 1);
		else if (e.code === "Digit0") board ? setBoardZoom("reset") : setTermFont(DEFAULT_FONT_SIZE);
		else return;
		e.preventDefault();
		e.stopPropagation();
	},
	true,
);

// ───────── 境界のドラッグ（ターミナルは右固定） ─────────

const appEl = $("app");
const splitter = $("splitter");
let ratio = Number(load("boardRatio")) || 0.7;

function applyLayout() {
	ratio = clampRatio(ratio);
	// fr の合計を 1 にすると、片方が最小幅に当たったとき余りが配られずターミナルの右に空白が出る（layout.ts）
	const flex = gridFlex(ratio);
	appEl.style.setProperty("--board", flex.board);
	appEl.style.setProperty("--dock", flex.dock);
}

splitter.addEventListener("pointerdown", (e) => {
	e.preventDefault();
	splitter.setPointerCapture(e.pointerId);
	appEl.classList.add("dragging");
	// 2 つの領域と境界が並ぶ範囲（.app の padding の内側）。盤面は zoom がかかるので盤面の矩形は使わない
	const r = appEl.getBoundingClientRect();
	const cs = getComputedStyle(appEl);
	const start = r.left + parseFloat(cs.paddingLeft);
	const end = r.right - parseFloat(cs.paddingRight);
	const gutter = splitter.getBoundingClientRect().width;
	const move = (ev: PointerEvent) => {
		ratio = ratioFromPointer(ev.clientX, start, end, gutter, MIN_SIZE);
		applyLayout();
	};
	let done = false;
	const up = () => {
		if (done) return;
		done = true;
		appEl.classList.remove("dragging");
		splitter.removeEventListener("pointermove", move);
		splitter.removeEventListener("pointerup", up);
		splitter.removeEventListener("pointercancel", up);
		splitter.removeEventListener("lostpointercapture", up);
		store("boardRatio", String(ratio));
		// 幅が確定してから、念のためもう一度合わせる（ResizeObserver の取りこぼし対策）
		requestAnimationFrame(fitCurrent);
	};
	splitter.addEventListener("pointermove", move);
	splitter.addEventListener("pointerup", up);
	splitter.addEventListener("pointercancel", up);
	splitter.addEventListener("lostpointercapture", up);
});
// ダブルクリックで 7:3 に戻す
splitter.addEventListener("dblclick", () => {
	ratio = 0.7;
	store("boardRatio", String(ratio));
	applyLayout();
	requestAnimationFrame(fitCurrent);
});
applyLayout();

// 縦タブの領域は基本隠す（既定）。ヘッダーの「タブ」で開閉し、状態は localStorage の vtabsHidden に覚える。
// 隠れている間も、ask の「!」と件数・待ち・失敗は GUI 側のバッジで見える。
let vtabsHidden = load("vtabsHidden") !== "0";
function setVtabs(hidden: boolean, persist = true) {
	if (hidden === vtabsHidden && persist === false) return;
	vtabsHidden = hidden;
	if (persist) store("vtabsHidden", hidden ? "1" : "0");
	document.querySelector<HTMLElement>(".dock")?.classList.toggle("vtabs-off", hidden);
	document.querySelector<HTMLElement>("#vtabs-toggle")?.setAttribute("aria-pressed", String(!hidden));
	requestAnimationFrame(fitCurrent);
}
document.querySelector("#vtabs-toggle")?.addEventListener("click", () => setVtabs(!vtabsHidden));
setVtabs(vtabsHidden);

// ───────── 縦タブの幅（左端のドラッグ。localStorage の vtabsW）とツールチップ ─────────

const dockEl = document.querySelector<HTMLElement>(".dock")!;
const vtabsGrip = $("vtabs-grip");
let vtabsW = parseVtabsW(load("vtabsW"));

function applyVtabsW() {
	vtabsW = clampVtabsW(vtabsW, dockEl.getBoundingClientRect().width);
	appEl.style.setProperty("--vtabs-w", `${vtabsW}px`);
}
vtabsGrip.addEventListener("pointerdown", (e) => {
	e.preventDefault();
	vtabsGrip.setPointerCapture(e.pointerId);
	appEl.classList.add("vtabs-dragging");
	const dr = dockEl.getBoundingClientRect();
	const move = (ev: PointerEvent) => {
		vtabsW = vtabsWFromPointer(ev.clientX, dr.right, dr.width);
		applyVtabsW();
	};
	let done = false;
	const up = () => {
		if (done) return;
		done = true;
		appEl.classList.remove("vtabs-dragging");
		vtabsGrip.removeEventListener("pointermove", move);
		vtabsGrip.removeEventListener("pointerup", up);
		vtabsGrip.removeEventListener("pointercancel", up);
		vtabsGrip.removeEventListener("lostpointercapture", up);
		store("vtabsW", String(vtabsW));
		requestAnimationFrame(fitCurrent);
	};
	vtabsGrip.addEventListener("pointermove", move);
	vtabsGrip.addEventListener("pointerup", up);
	vtabsGrip.addEventListener("pointercancel", up);
	vtabsGrip.addEventListener("lostpointercapture", up);
});
vtabsGrip.addEventListener("dblclick", () => {
	vtabsW = VTABS_DEFAULT;
	store("vtabsW", String(vtabsW));
	applyVtabsW();
	requestAnimationFrame(fitCurrent);
});
applyVtabsW();
// 窓やドックの幅が変わって上限を超えたら詰める（保存値は変えない）
new ResizeObserver(() => {
	if (appEl.classList.contains("vtabs-dragging")) return;
	const w = clampVtabsW(parseVtabsW(load("vtabsW")), dockEl.getBoundingClientRect().width);
	if (w !== vtabsW) {
		vtabsW = w;
		appEl.style.setProperty("--vtabs-w", `${w}px`);
	}
}).observe(dockEl);

// ツールチップ（WKWebView の title は出にくいのでカスタム。300ms 遅延、× の上では出さない）
const tabTip = $("tab-tip");
let tipTimer: ReturnType<typeof setTimeout> | undefined;
function hideTabTip() {
	clearTimeout(tipTimer);
	tabTip.hidden = true;
}
tabsEl.addEventListener("mouseover", (e) => {
	const tab = (e.target as HTMLElement).closest<HTMLElement>(".tab");
	hideTabTip();
	if (!tab || (e.target as HTMLElement).closest(".x") || appEl.classList.contains("vtabs-dragging")) return;
	tipTimer = setTimeout(() => {
		if (!tab.isConnected) return;
		const title = tab.dataset.tipTitle ?? "";
		const sub = tab.dataset.tipSub ?? "";
		const wait = tab.dataset.tipWait ?? "";
		tabTip.innerHTML = `<div class="tt-title">${esc(title)}</div>${wait ? `<div class="tt-wait">判断待ち: ${esc(wait)}</div>` : ""}${sub && sub !== title ? `<div class="tt-sub">${esc(sub)}</div>` : ""}`;
		tabTip.hidden = false;
		const p = tipPosition(tab.getBoundingClientRect(), { w: tabTip.offsetWidth, h: tabTip.offsetHeight }, { w: window.innerWidth, h: window.innerHeight });
		tabTip.style.left = `${p.left}px`;
		tabTip.style.top = `${p.top}px`;
	}, 300);
});
tabsEl.addEventListener("mouseleave", hideTabTip);
tabsEl.addEventListener("pointerdown", hideTabTip);
tabsEl.addEventListener("scroll", hideTabTip);

function onTerms(list: TermInfo[]) {
	terms = list;
	trackBusy();
	for (const [id, tv] of tvs) {
		if (!terms.some((t) => t.id === id)) {
			tv.term.dispose();
			tv.el.remove();
			tvs.delete(id);
		}
	}
	for (const [id, tv] of shellTvs) {
		if (!terms.some((t) => t.id === id)) {
			tv.term.dispose();
			tv.el.remove();
			shellTvs.delete(id);
			shellOn.delete(id);
			fileOn.delete(id);
		}
	}
	if (!terms.some((t) => t.id === currentId)) void showTerm("main");
	renderTabs();
	renderBoard();
}

/** タブの色。sub mgr は開いた順に空き色を割り当て、localStorage（tabSlots）に保存して再起動後も同じにする */
function tabColors(): Map<string, string> {
	let saved: Record<string, number> = {};
	try {
		const v = JSON.parse(load("tabSlots") ?? "{}");
		if (v && typeof v === "object") saved = v;
	} catch {
		// 壊れていたら振り直す
	}
	const slots = assignSlots(terms.filter((t) => t.kind === "task").map((t) => t.id), saved);
	if (terms.length > 0 && JSON.stringify(slots) !== JSON.stringify(saved)) store("tabSlots", JSON.stringify(slots));
	return new Map(terms.map((t) => [t.id, t.kind === "task" ? slotColor(slots[t.id]!) : fixedColor(t.kind)]));
}

/** 領域の右辺を、選択中のタブの高さだけ切り抜く（index.css の .dock::before の clip-path） */
function syncSelTab() {
	const dock = document.querySelector<HTMLElement>(".dock");
	const sel = tabsEl.querySelector<HTMLElement>('.tab[aria-current="true"]');
	if (!dock) return;
	if (!sel) {
		dock.style.setProperty("--sel-a", "0px");
		dock.style.setProperty("--sel-b", "0px");
		return;
	}
	const d = dock.getBoundingClientRect().top + 6; // .dock::before の上端（margin-top 6px）
	const r = sel.getBoundingClientRect();
	dock.style.setProperty("--sel-a", `${Math.round(r.top + 2 - d)}px`);
	dock.style.setProperty("--sel-b", `${Math.round(r.bottom - 2 - d)}px`);
}
tabsEl.addEventListener("scroll", syncSelTab);
window.addEventListener("resize", syncSelTab);

/** 縦タブの「!」から開く回答ポップ（質問・選択肢・自由回答）。回答は handoff の経路でそのセッションに人の発言として貼る */
const askPopEl = document.createElement("div");
askPopEl.className = "askpop";
askPopEl.hidden = true;
document.body.appendChild(askPopEl);
function renderAskPop() {
	if (!askPop) return void (askPopEl.hidden = true);
	const list = asks.filter((a) => askTermId(a.from) === askPop!.termId);
	if (!list.length) {
		askPop = null;
		return void (askPopEl.hidden = true);
	}
	askPop.index = Math.min(askPop.index, list.length - 1);
	const a = list[askPop.index]!;
	const t = terms.find((x) => x.id === askPop!.termId);
	askPopEl.innerHTML = `<div class="ap-h"><b>${esc(t ? (t.kind === "task" ? t.title : ROLE[t.kind]) : a.from)}</b>${a.inferred ? '<span class="ap-inf" title="書き忘れを自動で拾った問い">推定</span>' : ""}<span class="ap-n">${list.length > 1 ? `${askPop.index + 1} / ${list.length}` : ""}</span><button class="ap-x" data-apx type="button" title="閉じる">×</button></div>
		<p class="ap-q">${esc(a.question)}</p>
		${a.options.length ? `<div class="ap-o">${a.options.map((o, i) => `<button type="button" class="ap-opt${o.recommended ? " rec" : ""}" data-apo="${i}"><b>${esc(o.label)}${o.recommended ? " ★" : ""}</b>${o.detail ? `<span>${esc(o.detail)}</span>` : ""}</button>`).join("")}</div>` : ""}
		${a.free ? '<div class="ap-f"><input data-apf placeholder="自由に答える（Enter で送信）"><button type="button" data-aps>送信</button></div>' : ""}
		${list.length > 1 ? '<div class="ap-nav"><button type="button" data-apn="-1">前の問い</button><button type="button" data-apn="1">次の問い</button></div>' : ""}`;
	askPopEl.hidden = false;
}
const sendAsk = async (id: string, answer: string) => {
	if (!answer.trim()) return;
	const r = await api.askAnswer({ id, answer });
	if (!r.ok) toast(`回答できなかった: ${r.error ?? ""}`);
	else toast("回答を送った");
};
askPopEl.addEventListener("click", (e) => {
	const t = e.target as HTMLElement;
	if (!askPop) return;
	const list = asks.filter((a) => askTermId(a.from) === askPop!.termId);
	const a = list[askPop.index];
	if (t.closest("[data-apx]")) {
		askPop = null;
		return void renderAskPop();
	}
	const n = t.closest<HTMLElement>("[data-apn]");
	if (n) {
		askPop.index = (askPop.index + Number(n.dataset["apn"]) + list.length) % list.length;
		return renderAskPop();
	}
	const o = t.closest<HTMLElement>("[data-apo]");
	if (o && a) return void sendAsk(a.id, a.options[Number(o.dataset["apo"])]!.label);
	if (t.closest("[data-aps]") && a) {
		const inp = askPopEl.querySelector<HTMLInputElement>("[data-apf]");
		if (inp?.value.trim()) void sendAsk(a.id, inp.value);
	}
});
askPopEl.addEventListener("keydown", (e) => {
	if (e.key === "Escape") {
		askPop = null;
		return renderAskPop();
	}
	const inp = (e.target as HTMLElement).closest<HTMLInputElement>("[data-apf]");
	if (inp && e.key === "Enter" && !e.isComposing && askPop) {
		const a = asks.filter((x) => askTermId(x.from) === askPop!.termId)[askPop.index];
		if (a && inp.value.trim()) void sendAsk(a.id, inp.value);
	}
});
tabsEl.addEventListener("click", (e) => {
	const b = (e.target as HTMLElement).closest<HTMLElement>("[data-ask-term]");
	if (!b) return;
	e.stopPropagation();
	askPop = { termId: b.dataset["askTerm"]!, index: 0 };
	renderAskPop();
	const r = b.getBoundingClientRect();
	askPopEl.style.top = `${Math.max(8, Math.min(window.innerHeight - askPopEl.offsetHeight - 8, r.top))}px`;
	askPopEl.style.right = `${Math.max(8, window.innerWidth - r.left + 8)}px`;
	askPopEl.querySelector<HTMLInputElement>("[data-apf]")?.focus();
}, true);

function renderTabs() {
	refreshGui();
	const now = Date.now();
	const colors = tabColors();
	const keepTop = tabsEl.scrollTop;
	const cur = terms.find((t) => t.id === currentId);
	document.querySelector<HTMLElement>(".dock")?.style.setProperty("--tab-dock", cur ? colors.get(cur.id)! : "var(--focus)");
	tabsEl.innerHTML = terms
		.map((t) => {
			const myAsks = asks.filter((a) => askTermId(a.from) === t.id);
			const wait = t.waiting
				? `<span class="wait" data-wait="${t.waiting}" aria-label="判断待ち">!</span>`
				: myAsks.length
					? `<span class="wait askb" data-wait="question" data-ask-term="${esc(t.id)}" title="人への問いが ${myAsks.length} 件。押して回答" aria-label="人への問い ${myAsks.length} 件">${myAsks.length > 1 ? myAsks.length : "!"}</span>`
					: "";
			const mk = t.active ? '<span class="mk busy"></span>' : t.unread ? '<span class="mk unread"></span>' : !t.running ? '<span class="mk off"></span>' : "";
			const close = t.kind === "task" ? `<span class="x" data-close="${esc(t.id)}" title="sub mgr を閉じる（タスクノートは残る）">×</span>` : "";
			const tip = t.taskPath ?? (t.kind === "system" ? "システム改修 sub mgr（manager システム自体の改修。日をまたいでも同じ会話）" : t.kind === "self" ? "自己改善 sub mgr（self impl mgr。eod 処理・retro・改善提案。日をまたいでも同じ会話）" : "mgr（人の窓口とルーティング）");
			const badge = t.id === currentId ? "" : workerBadge(t.id, now);
			return `<button class="tab" type="button" draggable="true" style="--tab-color:${colors.get(t.id)}" data-term="${esc(t.id)}" aria-current="${t.id === currentId}" data-tip-title="${esc(t.kind === "task" ? t.title : ROLE[t.kind])}" data-tip-sub="${esc(tip)}" data-tip-wait="${t.waiting ? esc(WAIT_LABEL[t.waiting]) : ""}">${wait}${mk}<span class="tx"><span class="role">${ROLE[t.kind]}</span>${t.kind === "task" ? `<span class="label">${esc(t.title)}</span>` : ""}</span>${badge}${close}</button>`;
		})
		.join("");
	tabsEl.scrollTop = keepTop;
	syncSelTab();
	requestAnimationFrame(syncSelTab);
	renderStrip(now);
	stripKey = workersKey(now);
}
tabsEl.addEventListener("click", async (e) => {
	const el = e.target as HTMLElement;
	const close = el.closest<HTMLElement>("[data-close]");
	if (close) {
		e.stopPropagation();
		await api.closeTerm({ id: close.dataset.close! });
		return;
	}
	const b = el.closest<HTMLElement>("[data-term]");
	if (b) void showTerm(b.dataset.term!);
});

async function openTaskTerm(taskPath: string) {
	const info = await api.openTask({ taskPath });
	if (!terms.some((t) => t.id === info.id)) terms = [...terms, info];
	await showTerm(info.id);
}

// ───────── 定型の呼びかけ ─────────

const MAIN_CMDS: [string, string][] = [
	["/boot-manager", "始業"],
	["/gm", "朝ブリーフ"],
	["/triage", "Slack 仕分け"],
	["/eod", "終業"],
];
const TASK_CMDS: [string, string][] = [
	["このタスクの完了条件・手順・期限を決めて、着手できる状態にしたい", "着手の準備"],
	["このタスクを WBS に分解したい。1 日以内の作業単位まで", "WBS に分解"],
	["判断に要る材料を下調べしてまとめて", "下調べ"],
	["ここまでの決定をタスクノートに書いて、next_action と ready を更新して", "記録する"],
];

function renderFoot() {
	const t = terms.find((x) => x.id === currentId);
	const cmds = t?.kind === "task" ? TASK_CMDS : t?.kind === "system" || t?.kind === "self" ? [] : MAIN_CMDS;
	footEl.innerHTML =
		cmds.map(([cmd, label]) => `<button type="button" data-cmd="${esc(cmd)}">${esc(label)}</button>`).join("");
	footEl.hidden = !cmds.length;
}
footEl.addEventListener("click", (e) => {
	const b = (e.target as HTMLElement).closest<HTMLElement>("[data-cmd]");
	if (b) typeLine(b.dataset.cmd!);
});

// ───────── 通知 ─────────

let toastTimer: ReturnType<typeof setTimeout> | null = null;
/** 下に出る短い知らせ。sticky は閉じるまで出しておく（案内用） */
function toast(text: string, action?: () => void, opts: { label?: string; sticky?: boolean } = {}) {
	toastEl.innerHTML =
		`<span>${esc(text)}</span>${action ? `<button type="button" class="link" data-act>${esc(opts.label ?? "開く")}</button>` : ""}` +
		(opts.sticky ? '<button type="button" class="link" data-dismiss>閉じる</button>' : "");
	toastEl.hidden = false;
	toastEl.querySelector("[data-act]")?.addEventListener("click", () => {
		action?.();
		toastEl.hidden = true;
	});
	toastEl.querySelector("[data-dismiss]")?.addEventListener("click", () => (toastEl.hidden = true));
	if (toastTimer) clearTimeout(toastTimer);
	toastTimer = opts.sticky ? null : setTimeout(() => (toastEl.hidden = true), 6000);
}

// ───────── ファイル・パス・テキストのドロップ（ターミナルに Terminal.app と同じくエスケープしたパスを渡す） ─────────

initDrop({
	api,
	dock: document.querySelector<HTMLElement>(".dock")!,
	board: boardEl,
	onMd: dropMd,
	onTerm: dropTerm,
	paste,
	toast: (text) => toast(text),
});

// ───────── ウィンドウが前面か（前面でなければ声かけを macOS の通知でも出す） ─────────

window.addEventListener("focus", () => post.windowFocus({ focused: true }));
window.addEventListener("blur", () => post.windowFocus({ focused: false }));
document.addEventListener("visibilitychange", () => {
	if (shouldRefreshSheet(current?.path, document.visibilityState === "visible")) void openDoc(SHEET_TAB);
});
document.addEventListener("visibilitychange", () => post.windowFocus({ focused: document.visibilityState === "visible" && document.hasFocus() }));

// ───────── ファイル変更の反映 ─────────

async function refreshState() {
	state = await api.getState({});
	const brief = state.briefs.find((b) => b.name === state!.today);
	briefDoc = brief ? await api.readDoc({ path: brief.path }) : null;
	renderBoard();
	renderDocTabs();
}

async function onStateChanged(paths: string[]) {
	await refreshState();
	if (current && paths.some((p) => p === current!.path)) openDoc(current.path, true);
}

// ───────── 起動 ─────────

(async () => {
	// 等幅フォントを先に読み込んでおく（xterm は開いた時点の字幅で桁を決める）
	try {
		await document.fonts.load(`${termFontSize}px "JetBrainsMono Nerd Font Mono"`);
	} catch {
		// なければ代わりのフォントで続ける
	}
	terms = await api.terms({});
	trackBusy();
	workers = await api.workers({});
	asks0();
	links = await api.links({});
	await refreshState();
	renderTabs();
	await restoreAfterReload();
})();

// ───────── 開発時のリロード（WebView だけ読み込み直したとき、開いていた画面に戻す） ─────────
// bun 側（dev-reload.ts）が画面のコードを作り直して location.reload() する。
// ターミナルは bun 側で動き続けており、showTerm の attach で直近の出力から描き直される。

function sessionGet(key: string): string | null {
	try {
		return sessionStorage.getItem(key);
	} catch {
		return null;
	}
}

window.addEventListener("pagehide", () => {
	rememberScroll();
	try {
		sessionStorage.setItem(
			RELOAD_KEY,
			encodeReloadState({ term: currentId, docs: docTabs.map((t) => ({ ...t })), current: current?.path ?? null, at: Date.now() }),
		);
	} catch {
		// 残せなければ、次は既定の画面で始める
	}
});

async function restoreAfterReload() {
	const saved = decodeReloadState(sessionGet(RELOAD_KEY), Date.now());
	try {
		sessionStorage.removeItem(RELOAD_KEY);
	} catch {
		// 読めない環境なら何もしない
	}
	if (saved && saved.docs.length) {
		const legacy = (p: string) => p === "app:now" || p === "app:readme"; // 廃止したタブ
		docTabs = saved.docs.filter((t) => !legacy(t.path));
		if (saved.current && !legacy(saved.current)) await openDoc(saved.current);
		else renderDocTabs();
	}
	await showTerm(pickTerm(saved?.term, terms.map((t) => t.id)));
}

/** 起動時に、すでにある人への問いを読む（以後は asksChanged の push） */
function asks0() {
	void api.asks({}).then((list) => {
		asks = list;
		renderTabs();
	});
}
