// タイムブロック（DailyNote の `## Goal` 配下の `- [ ] 13:15 - 13:35 [[ノート名]]` 行）の純関数。DOM・ファイルに触れない。
// 行の同定は「時刻とノート名」。DailyNote が外で編集されていても、見つからなければ何もしない（呼び出し側が通知）。
// 書き換えるのは Goal 見出しの配下の、この記法の行だけ。ほかの行・見出しは 1 文字も触らない。

export type TimeBlock = { start: string; end: string; title: string; done: boolean };
export type BlockKey = { start: string; end: string; title: string };
export type EditResult = { ok: true; md: string } | { ok: false; reason: string };

const LINE_RE = /^(\s*- \[)( |x|X)(\] )(\d{1,2}:\d{2}) - (\d{1,2}:\d{2}) \[\[([^\]\n]+)\]\](\s*)$/;
const GOAL_RE = /^##\s+Goal\s*$/;
const HEADING_RE = /^#{1,6}\s/;
const HM_RE = /^\d{1,2}:\d{2}$/;

export const toMin = (hm: string): number => Number(hm.split(":")[0]) * 60 + Number(hm.split(":")[1]);
export const fmtHm = (min: number): string => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
/** 「9:05」→「09:05」。不正なら null */
export function normHm(s: string): string | null {
	if (!HM_RE.test(s)) return null;
	const m = toMin(s);
	return m >= 0 && m <= 24 * 60 && Number(s.split(":")[1]) < 60 ? fmtHm(m) : null;
}

/** Goal 見出しの配下の範囲 [from, to)（見出し行の次〜次の見出しの手前）。見出しが無ければ null */
export function goalRange(lines: readonly string[]): { head: number; from: number; to: number } | null {
	const head = lines.findIndex((l) => GOAL_RE.test(l));
	if (head < 0) return null;
	let to = lines.length;
	for (let i = head + 1; i < lines.length; i++)
		if (HEADING_RE.test(lines[i]!)) {
			to = i;
			break;
		}
	return { head, from: head + 1, to };
}

const sameKey = (m: RegExpExecArray, k: BlockKey) => normHm(m[4]!) === normHm(k.start) && normHm(m[5]!) === normHm(k.end) && m[6] === k.title;

/** Goal 配下のブロック行（行番号つき） */
export function parseBlocks(md: string): (TimeBlock & { line: number })[] {
	const lines = md.split("\n");
	const r = goalRange(lines);
	if (!r) return [];
	const out: (TimeBlock & { line: number })[] = [];
	for (let i = r.from; i < r.to; i++) {
		const m = LINE_RE.exec(lines[i]!);
		const s = m && normHm(m[4]!);
		const e = m && normHm(m[5]!);
		if (m && s && e) out.push({ line: i, start: s, end: e, title: m[6]!, done: m[2] !== " " });
	}
	return out;
}

/** 入力の検証。問題があれば理由 */
export function validate(b: { start: string; end: string; title: string }): string | null {
	const s = normHm(b.start);
	const e = normHm(b.end);
	if (!s || !e) return "時刻は HH:MM で指定する";
	if (toMin(s) >= toMin(e)) return "終了は開始より後にする";
	const t = b.title.trim();
	if (!t) return "タイトルが空";
	if (/[\[\]\n\r|]/.test(t)) return "タイトルに [ ] | 改行は使えない";
	return null;
}

export const formatLine = (b: { start: string; end: string; title: string }): string => `- [ ] ${normHm(b.start)} - ${normHm(b.end)} [[${b.title.trim()}]]`;

/**
 * 追加。Goal 配下の最後の内容行の次に入れる（次の見出しの直前の空行は残す）。
 * Goal 見出しが無ければ、最初の見出しの手前（無ければ末尾）に `## Goal` を作って入れる。
 * md が空（ファイルが無い）なら、人の DailyNote と同じ見出し構成で作る。
 */
export function addBlock(md: string, b: { start: string; end: string; title: string }): EditResult {
	const bad = validate(b);
	if (bad) return { ok: false, reason: bad };
	const line = formatLine(b);
	if (!md.trim()) return { ok: true, md: `## Goal\n${line}\n\n## ToDo\n\n\n## Memo\n\n# Schedule\n` };
	const lines = md.split("\n");
	const r = goalRange(lines);
	if (r) {
		let at = r.to;
		while (at > r.from && lines[at - 1]!.trim() === "") at--;
		lines.splice(at, 0, line);
		return { ok: true, md: lines.join("\n") };
	}
	// frontmatter の後ろ、最初の見出しの手前
	let from = 0;
	if (lines[0] === "---") {
		const close = lines.indexOf("---", 1);
		if (close > 0) from = close + 1;
	}
	let at = lines.findIndex((l, i) => i >= from && HEADING_RE.test(l));
	if (at < 0) at = lines.length;
	lines.splice(at, 0, "## Goal", line, "");
	return { ok: true, md: lines.join("\n") };
}

function locate(lines: string[], key: BlockKey): { i: number; m: RegExpExecArray } | { reason: string } {
	const r = goalRange(lines);
	if (!r) return { reason: "DailyNote に Goal 見出しが無い" };
	for (let i = r.from; i < r.to; i++) {
		const m = LINE_RE.exec(lines[i]!);
		if (m && sameKey(m, key)) return m[2] !== " " ? { reason: "完了済み（[x]）の行は編集しない" } : { i, m };
	}
	return { reason: "その行が DailyNote に見つからない（外で編集された）" };
}

/** 時刻・タイトルの書き換え（行の他の部分は保つ） */
export function updateBlock(md: string, key: BlockKey, to: { start: string; end: string; title: string }): EditResult {
	const bad = validate(to);
	if (bad) return { ok: false, reason: bad };
	const lines = md.split("\n");
	const f = locate(lines, key);
	if ("reason" in f) return { ok: false, reason: f.reason };
	const { m } = f;
	lines[f.i] = `${m[1]}${m[2]}${m[3]}${normHm(to.start)} - ${normHm(to.end)} [[${to.title.trim()}]]${m[7]}`;
	return { ok: true, md: lines.join("\n") };
}

/** 行の削除 */
export function removeBlock(md: string, key: BlockKey): EditResult {
	const lines = md.split("\n");
	const f = locate(lines, key);
	if ("reason" in f) return { ok: false, reason: f.reason };
	lines.splice(f.i, 1);
	return { ok: true, md: lines.join("\n") };
}

// ───────── カレンダー提案 ─────────

/** `yymmdd` 記法（2026-11-30 → 261130） */
export const yymmdd = (date: string): string => `${date.slice(2, 4)}${date.slice(5, 7)}${date.slice(8, 10)}`;
/** ノート名に使えない文字（Obsidian: # ^ [ ] | \ / : ? * " < >）を除く */
export const safeTitle = (s: string): string => s.replace(/[#^\[\]|\\/:?*"<>]/g, " ").replace(/\s+/g, " ").trim();
/** 提案のノート名。先頭に yymmdd */
export const suggestName = (date: string, title: string): string => `${yymmdd(date)} ${safeTitle(title)}`;

export type CalEvent = { start: string; end: string; title: string; status?: string };

/** まだ DailyNote にないカレンダーの予定だけを提案にする（辞退・時刻不正は除く。同じ名前のブロックがあれば済み） */
export function suggestBlocks(events: readonly CalEvent[], blocks: readonly { title: string }[], date: string): { start: string; end: string; title: string }[] {
	const have = new Set(blocks.map((b) => b.title));
	const seen = new Set<string>();
	const out: { start: string; end: string; title: string }[] = [];
	for (const e of events) {
		if (e.status === "辞退") continue;
		const s = normHm(e.start);
		const en = normHm(e.end);
		const title = suggestName(date, e.title);
		if (!s || !en || toMin(s) >= toMin(en) || !safeTitle(e.title) || have.has(title) || seen.has(`${s}${en}${title}`)) continue;
		seen.add(`${s}${en}${title}`);
		const w = wrapRange(toMin(s), toMin(en)); // 予定が 15 分刻みでなければ外側へ丸めて包む
		out.push({ start: fmtHm(w.start), end: fmtHm(w.end), title });
	}
	return out;
}

// ───────── 時間の操作（ドラッグ） ─────────

export const SNAP_MIN = 15;
export const snapMin = (min: number, step = SNAP_MIN): number => Math.round(min / step) * step;
/** 15 分単位に外側へ丸める（開始は切り捨て、終了は切り上げ）。範囲は 0:00〜24:00、最小 15 分 */
export function wrapRange(start: number, end: number, step = SNAP_MIN): { start: number; end: number } {
	const lo = Math.max(0, Math.min(24 * 60 - step, Math.floor(start / step) * step));
	const hi = Math.max(lo + step, Math.min(24 * 60, Math.ceil(end / step) * step));
	return { start: lo, end: hi };
}

/**
 * ポインタ位置 → 0:00 からの分。レーン（0:00〜24:00 の全高）の矩形（getBoundingClientRect）との比で出す。
 * clientY・top・height はすべて同じ座標系（矩形由来）なので、CSS zoom（ダッシュボードの拡大）・ピンチ拡縮・スクロール量に依らず合う。
 * offsetHeight など zoom 前の値と混ぜない（混ぜるとズームの倍率ぶんずれる）。
 */
export function minutesFromPointer(clientY: number, laneTop: number, laneHeight: number): number {
	if (!(laneHeight > 0) || !Number.isFinite(clientY) || !Number.isFinite(laneTop)) return 0;
	return Math.max(0, Math.min(24 * 60, ((clientY - laneTop) / laneHeight) * 24 * 60));
}
/** ポインタの移動量（px）→ 分（同じ矩形の高さで割る） */
export const deltaMinutes = (dy: number, laneHeight: number): number => (laneHeight > 0 && Number.isFinite(dy) ? (dy / laneHeight) * 24 * 60 : 0);
/** 0:00〜24:00 の位置（%）。レーンの高さに対する割合なので、縮尺・zoom に依らない */
export const pctOfDay = (min: number): number => (Math.max(0, Math.min(24 * 60, min)) / (24 * 60)) * 100;

/** 長さを保って移動。0:00〜24:00 に収める（はみ出す分は手前で止める） */
export function moveRange(start: number, end: number, delta: number): { start: number; end: number } {
	const len = end - start;
	const s = Math.max(0, Math.min(24 * 60 - len, snapMin(start + delta)));
	return { start: s, end: s + len };
}
/** 終了だけを動かす。最小 15 分、24:00 まで */
export const resizeEnd = (start: number, end: number, delta: number): { start: number; end: number } => ({ start, end: Math.max(start + SNAP_MIN, Math.min(24 * 60, snapMin(end + delta))) });
/** 空き時間のドラッグ（2 点）→ 範囲。15 分単位に外側へ丸め、最小 15 分（ドラッグした範囲を包む） */
export const dragRange = (a: number, b: number): { start: number; end: number } => wrapRange(Math.min(a, b), Math.max(a, b));

/** 重なりを横に並べる lane（開始順。終わった lane を再利用） */
export function assignLanes(items: readonly { a: number; b: number }[]): number[] {
	const order = items.map((_, i) => i).sort((x, y) => items[x]!.a - items[y]!.a || items[y]!.b - items[x]!.b);
	const ends: number[] = [];
	const lane = new Array<number>(items.length).fill(0);
	for (const i of order) {
		let l = ends.findIndex((e) => e <= items[i]!.a);
		if (l < 0) l = ends.push(0) - 1;
		ends[l] = items[i]!.b;
		lane[i] = l;
	}
	return lane;
}

// ───────── 時刻の選択（入力欄の select） ─────────

/** 15 分刻みの時刻（00:00〜24:00） */
export const TIME_OPTIONS: string[] = Array.from({ length: 24 * 4 + 1 }, (_, i) => fmtHm(i * SNAP_MIN));
/** 選択肢。今の値が 15 分刻みでなければ（外で編集された行など）、その値も選べるように加える */
export function optionsWith(current: string): string[] {
	const n = normHm(current);
	return n && !TIME_OPTIONS.includes(n) ? [...TIME_OPTIONS, n].sort((a, b) => toMin(a) - toMin(b)) : TIME_OPTIONS;
}
/** 範囲の表示（ghost・入力欄） */
export const rangeLabel = (start: number, end: number): string => `${fmtHm(start)} - ${fmtHm(end)}`;
