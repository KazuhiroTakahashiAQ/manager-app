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

export type RunBar = { id: string; cat: RunCat; a: number; b: number; text: string; title: string; live: boolean; lane: number; task: string; summary: string; app: string; termId: string };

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
	acts.forEach((x, i) => {
		if (!known.has(x.label) || x.label === "worker" || !isHm(x.from) || !isHm(x.to)) return;
		const a = toMin(x.from);
		const b = Math.max(toMin(x.to), a + MIN_LEN);
		const what = [x.task, x.app, x.summary].filter(Boolean).join(" · ");
		out.push({ id: `act${i}`, cat: x.label as RunCat, a, b, text: what || (labels[x.label] ?? x.label), title: `${x.from}-${x.to} ${labels[x.label] ?? x.label}${what ? `\n${what}` : ""}`, live: false, task: x.task ?? "", summary: x.summary ?? "", app: x.app ?? "", termId: "" });
	});
	const dayEnd = day.getTime() + 24 * 3600_000;
	for (const w of workers) {
		const end = w.endedAt || now;
		if (!w.startedAt || w.startedAt >= dayEnd || end < day.getTime()) continue;
		const a = Math.max(0, minOfDay(w.startedAt, day));
		const b = Math.min(24 * 60, Math.max(minOfDay(end, day), a + MIN_LEN));
		out.push({ id: `wk${w.id}`, cat: "worker", a, b, text: `${w.type} ${w.description}`.trim(), title: `worker ${w.type}\n${w.description}`, task: "", summary: "", app: "", termId: w.termId ?? "", live: isToday && !w.endedAt && w.state === "running" });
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

/** 表示の設定。show は実行状況全体、hidden は隠すカテゴリ。既定は全部表示 */
export type RunsVis = { show: boolean; hidden: RunCat[] };
export const defaultVis = (): RunsVis => ({ show: true, hidden: [] });

export function parseVis(raw: string | null | undefined): RunsVis {
	try {
		const v = raw ? (JSON.parse(raw) as { show?: unknown; hidden?: unknown }) : null;
		if (!v || typeof v !== "object" || Array.isArray(v) || typeof v.show !== "boolean" || !Array.isArray(v.hidden)) return defaultVis();
		const keys = new Set<string>(RUN_CATS.map((c) => c.key));
		return { show: v.show, hidden: [...new Set(v.hidden.filter((k): k is RunCat => typeof k === "string" && keys.has(k)))] };
	} catch {
		return defaultVis();
	}
}
export const serializeVis = (v: RunsVis): string => JSON.stringify({ show: v.show, hidden: v.hidden });

/** 表示するバー。重なりの lane は隠したものを除いて詰め直す */
export function visibleBars(bars: readonly RunBar[], vis: RunsVis): RunBar[] {
	if (!vis.show) return [];
	const shown = bars.filter((b) => !vis.hidden.includes(b.cat));
	const lanes: number[] = [];
	return shown.map((e) => {
		let lane = lanes.findIndex((end) => end <= e.a);
		if (lane < 0) lane = lanes.push(0) - 1;
		lanes[lane] = e.b;
		return { ...e, lane };
	});
}
