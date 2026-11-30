// タイムラインに載せる「実行状況」（活動の記録の区間と worker の稼働区間）。DOM に触れない純関数。
// カテゴリ: 活動の label（task / related / off / idle）と worker。色は tab-color と同じ oklch（L・C 固定、色相だけ変える）。
// sub mgr のセッション・ジョブは開始〜終了の時刻を持たないので載せない。

import { TAB_C, TAB_L } from "./tab-color";

export const RUN_CATS = [
	{ key: "task", label: "タスク", hue: 154 },
	{ key: "related", label: "関連の仕事", hue: 226 },
	{ key: "off", label: "関係ないこと", hue: 34 },
	{ key: "idle", label: "離席", hue: 250, gray: true },
	{ key: "worker", label: "worker", hue: 298 },
] as const;
export type RunCat = (typeof RUN_CATS)[number]["key"];

/** カテゴリの色（oklch。離席だけ彩度を落とす） */
export function runColor(cat: RunCat): string {
	const c = RUN_CATS.find((x) => x.key === cat)!;
	return `oklch(${TAB_L} ${"gray" in c ? 0.02 : TAB_C} ${c.hue})`;
}

export type RunBar = { id: string; cat: RunCat; a: number; b: number; text: string; title: string; live: boolean; lane: number; task: string; summary: string; app: string; termId: string;
	/** まとめた各区間（活動のみ。worker は空）。task / summary / app は最長の区間のもの（クリックのジャンプ先に使う） */
	items: RunItem[];
};
export type RunItem = { from: string; to: string; a: number; b: number; task: string; app: string; summary: string };

/** 同じカテゴリで、この分数以内の隙間ならまとめる */
export const MERGE_GAP_MIN = 5;
/** ポップアップに並べる区間の上限 */
export const POP_ROWS_MAX = 15;

/** 分 → 「1h20m」「45m」「2h」 */
export function fmtDur(min: number): string {
	const m = Math.max(0, Math.round(min));
	const h = Math.floor(m / 60);
	const r = m % 60;
	return h && r ? `${h}h${r}m` : h ? `${h}h` : `${r}m`;
}

type Raw = RunItem & { cat: RunCat };

/**
 * 活動の区間を、同じカテゴリで連続・近接（隙間 ≤ gap 分。重なりも含む）しているものを 1 本にまとめる。
 * 直前の区間が別カテゴリならまとめない（間に別カテゴリが挟まれば分かれる）。開始は最初、終了は最後。
 */
export function mergeSpans(spans: readonly Raw[], gap = MERGE_GAP_MIN): { cat: RunCat; a: number; b: number; items: RunItem[] }[] {
	const sorted = [...spans].sort((x, y) => x.a - y.a || y.b - x.b);
	const out: { cat: RunCat; a: number; b: number; items: RunItem[] }[] = [];
	for (const s of sorted) {
		const last = out[out.length - 1];
		const item: RunItem = { from: s.from, to: s.to, a: s.a, b: s.b, task: s.task, app: s.app, summary: s.summary };
		if (last && last.cat === s.cat && s.a - last.b <= gap) {
			last.items.push(item);
			last.b = Math.max(last.b, s.b);
		} else out.push({ cat: s.cat, a: s.a, b: s.b, items: [item] });
	}
	return out;
}

/** ポップアップに出す区間（上限まで）と、あふれた件数 */
export function popRows(items: readonly RunItem[], max = POP_ROWS_MAX): { rows: RunItem[]; more: number } {
	return { rows: items.slice(0, max), more: Math.max(0, items.length - max) };
}

/** まとめた区間のうち最長のもの（同じ長さなら先のもの）。クリックのジャンプ先と代表の要約に使う */
export const longestItem = (items: readonly RunItem[]): RunItem => items.reduce((best, it) => (it.b - it.a > best.b - best.a ? it : best), items[0]!);

const MIN_LEN = 15;
const toMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const isHm = (s: string) => /^\d{1,2}:\d{2}$/.test(s);
const minOfDay = (t: number, day: Date) => Math.round((t - day.getTime()) / 60000);

type Act = { from: string; to: string; label: string; task: string; app: string; summary: string };
type Wk = { id: string; termId?: string; type: string; description: string; state: string; startedAt: number; endedAt: number };

/**
 * 区間 → バー（分は 0:00 起点）。活動は from-to、worker は startedAt〜endedAt（作業中は now まで）。
 * day はその日の 0:00。isToday が false（過去日）なら作業中の表現（live）は付けない。その日にかからない worker は載せない。重なりは lane で左右に分ける。
 */
export function buildRunBars(acts: readonly Act[], workers: readonly Wk[], day: Date, now: number, labels: Record<string, string>, isToday = true): RunBar[] {
	const out: Omit<RunBar, "lane">[] = [];
	const known = new Set<string>(RUN_CATS.map((c) => c.key));
	const raws: Raw[] = [];
	for (const x of acts) {
		if (!known.has(x.label) || x.label === "worker" || !isHm(x.from) || !isHm(x.to)) continue;
		const a = toMin(x.from);
		raws.push({ cat: x.label as RunCat, from: x.from, to: x.to, a, b: Math.max(toMin(x.to), a), task: x.task ?? "", app: x.app ?? "", summary: x.summary ?? "" });
	}
	// 短い区間（5 分など）を読める長さに伸ばすとき、次の区間の開始までで止める（伸ばした分が次のバーと時間で重ならないように）。
	// 元の区間どうしが重なっているときだけ、重なりが残り、lane で横に並べる
	const groups = mergeSpans(raws);
	groups.forEach((g, i) => {
		const next = groups[i + 1]?.a ?? Infinity;
		g.b = Math.max(g.b, Math.min(g.a + MIN_LEN, next));
	});
	groups.forEach((g, i) => {
		const rep = longestItem(g.items);
		const label = labels[g.cat] ?? g.cat;
		const what = [rep.task, rep.app, rep.summary].filter(Boolean).join(" · ");
		const total = g.items.reduce((s, it) => s + (it.b - it.a), 0);
		const hm2 = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
		const many = g.items.length > 1;
		out.push({
			id: `act${i}`,
			cat: g.cat,
			a: g.a,
			b: g.b,
			text: many ? `${label} ${fmtDur(total)}` : what || label,
			title: many ? `${hm2(g.a)}-${hm2(Math.max(...g.items.map((it) => it.b)))} ${label} 合計 ${fmtDur(total)}・${g.items.length} 区間` : `${rep.from}-${rep.to} ${label}${what ? `\n${what}` : ""}`,
			live: false,
			task: rep.task,
			summary: rep.summary,
			app: rep.app,
			termId: "",
			items: g.items,
		});
	});
	const dayEnd = day.getTime() + 24 * 3600_000;
	for (const w of workers) {
		const end = w.endedAt || now;
		if (!w.startedAt || w.startedAt >= dayEnd || end < day.getTime()) continue;
		const a = Math.max(0, minOfDay(w.startedAt, day));
		const b = Math.min(24 * 60, Math.max(minOfDay(end, day), a + MIN_LEN));
		out.push({ id: `wk${w.id}`, cat: "worker", a, b, text: `${w.type} ${fmtDur(b - a)}`, title: `${w.type}（${fmtDur(b - a)}）${w.description ? `\n${w.description}` : ""}`, task: "", summary: "", app: "", termId: w.termId ?? "", items: [], live: isToday && !w.endedAt && w.state === "running" });
	}
	out.sort((x, y) => x.a - y.a || y.b - x.b);
	const lanes: number[] = [];
	return out.map((e) => {
		let lane = lanes.findIndex((end) => end <= e.a);
		if (lane < 0) lane = lanes.push(0) - 1;
		lanes[lane] = e.b;
		return { ...e, lane };
	});
}

/**
 * 表示の設定。show は「活動記録」（人の活動: task / related / off / idle）の表示、hidden はそのうち隠すカテゴリ、
 * agents は「エージェント稼働」（worker。人の活動ではない）の表示。既定は活動記録が全部表示、エージェント稼働は非表示。
 */
export type RunsVis = { show: boolean; hidden: Exclude<RunCat, "worker">[]; agents: boolean };
export const defaultVis = (): RunsVis => ({ show: true, hidden: [], agents: false });

/** 保存値 → 設定。壊れた値は既定。agents が無い旧い値は非表示にする（旧 hidden に worker があれば捨てる） */
export function parseVis(raw: string | null | undefined): RunsVis {
	try {
		const v = raw ? (JSON.parse(raw) as { show?: unknown; hidden?: unknown; agents?: unknown }) : null;
		if (!v || typeof v !== "object" || Array.isArray(v) || typeof v.show !== "boolean" || !Array.isArray(v.hidden)) return defaultVis();
		const keys = new Set<string>(RUN_CATS.filter((c) => c.key !== "worker").map((c) => c.key));
		return { show: v.show, hidden: [...new Set(v.hidden.filter((k): k is Exclude<RunCat, "worker"> => typeof k === "string" && keys.has(k)))], agents: v.agents === true };
	} catch {
		return defaultVis();
	}
}
export const serializeVis = (v: RunsVis): string => JSON.stringify({ show: v.show, hidden: v.hidden, agents: v.agents });

function relane(shown: readonly RunBar[]): RunBar[] {
	const lanes: number[] = [];
	return shown.map((e) => {
		let lane = lanes.findIndex((end) => end <= e.a);
		if (lane < 0) lane = lanes.push(0) - 1;
		lanes[lane] = e.b;
		return { ...e, lane };
	});
}

/** 「活動記録」列に出すバー（worker は含まない）。lane は隠したものを除いて詰め直す */
export function visibleBars(bars: readonly RunBar[], vis: RunsVis): RunBar[] {
	if (!vis.show) return [];
	return relane(bars.filter((b) => b.cat !== "worker" && !(vis.hidden as RunCat[]).includes(b.cat)));
}

/** 「エージェント稼働」列に出すバー（worker だけ） */
export function visibleAgents(bars: readonly RunBar[], vis: RunsVis): RunBar[] {
	return vis.agents ? relane(bars.filter((b) => b.cat === "worker")) : [];
}
