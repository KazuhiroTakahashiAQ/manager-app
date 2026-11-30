// タイムラインの縮尺（1 時間あたりの px）をカードの高さに合わせる。DOM に触れない純関数。
// 位置・高さは CSS 変数 --hpx（1 時間の px）からの calc で出すので、縮尺の変更は変数を書き換えるだけ（描き直し不要）。

/** 既定の縮尺（カードの高さが固定されていないとき） */
export const DEFAULT_HOUR_PX = 36;
/** これ未満には縮めない（15 分のバーが読める最低ライン）。下回るときはカード内の縦スクロール */
export const MIN_HOUR_PX = 16;
/** 大きくしすぎない上限 */
export const MAX_HOUR_PX = 64;

/** 使える高さ avail（px）に hours 時間ぶんを収める縮尺。scroll は下限で収まらない（縦スクロールになる）こと。半 px に丸める */
export function fitHourPx(avail: number, hours: number): { px: number; scroll: boolean } {
	if (!Number.isFinite(avail) || !Number.isFinite(hours) || hours <= 0) return { px: DEFAULT_HOUR_PX, scroll: false };
	const raw = avail / hours;
	const px = Math.max(MIN_HOUR_PX, Math.min(MAX_HOUR_PX, Math.floor(raw * 2) / 2));
	return { px, scroll: raw < MIN_HOUR_PX };
}

/** 時間 h（開始時刻からの時間数）の位置・長さを表す CSS 値 */
export const hy = (h: number): string => `calc(var(--hpx) * ${h})`;
/** 長さ（時間）から余白 gap を引いた高さ。最小 min px */
export const hlen = (h: number, gap: number, min: number): string => `max(calc(var(--hpx) * ${h} - ${gap}px), ${min}px)`;

// ───────── 表示範囲 ─────────
// 0:00〜24:00 をすべて描き、基本は 6:00〜21:00 をカード内の縦スクロール枠の初期位置にする。範囲外はスクロールで見る。
export const VIEW_FROM = 6;
export const VIEW_TO = 21;
export const VIEW_HOURS = VIEW_TO - VIEW_FROM;

/** スクロール位置（開始 0:00 からの時間数）→ scrollTop(px)。縮尺が変わっても同じ時刻が先頭に来る */
export const scrollTopFor = (hours: number, hourPx: number): number => Math.max(0, Math.round(hours * hourPx));
/** scrollTop(px) → 時間数。縮尺が不正なら基本の先頭（6:00） */
export const hoursFromScroll = (scrollTop: number, hourPx: number): number => (hourPx > 0 && Number.isFinite(scrollTop) ? scrollTop / hourPx : VIEW_FROM);


// ───────── ピンチ拡縮（トラックパッド） ─────────
export const ZOOM_MIN = 12;
export const ZOOM_MAX = 160;

/** 手動拡縮の縮尺。範囲外は丸める。不正値は現在のまま */
export function zoomHourPx(current: number, factor: number): number {
	if (!Number.isFinite(current) || current <= 0 || !Number.isFinite(factor) || factor <= 0) return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Number.isFinite(current) && current > 0 ? current : DEFAULT_HOUR_PX));
	return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, current * factor));
}

/** wheel（ctrlKey=ピンチ）の deltaY → 倍率。ピンチアウト（deltaY < 0）で拡大。1 イベントの変化は 0.8〜1.25 倍に抑える */
export const wheelFactor = (deltaY: number): number => (Number.isFinite(deltaY) ? Math.max(0.8, Math.min(1.25, Math.exp(-deltaY * 0.01))) : 1);

/** gesturechange の scale（ジェスチャ開始からの累積）→ 前回との比 */
export const gestureFactor = (scale: number, prevScale: number): number => (scale > 0 && prevScale > 0 ? scale / prevScale : 1);

/** 拡縮の中心（枠の上端からの cursorY px）の時刻が動かないスクロール位置 */
export function anchoredScrollTop(scrollTop: number, cursorY: number, oldPx: number, newPx: number): number {
	if (!(oldPx > 0) || !(newPx > 0)) return Math.max(0, scrollTop);
	const hours = (scrollTop + cursorY) / oldPx;
	return Math.max(0, hours * newPx - cursorY);
}

// ───────── 列の幅（カレンダー・タイムブロック・活動記録・エージェント稼働） ─────────
const LANE_WEIGHT: Record<string, number> = { cal: 1.4, tb: 1, act: 1, ag: 1 };

/** 出す列（左から）に重みで幅（%）を配る。合計 100 */
export function laneColumns(keys: readonly string[]): { key: string; left: number; width: number }[] {
	const total = keys.reduce((s, k) => s + (LANE_WEIGHT[k] ?? 1), 0) || 1;
	let left = 0;
	return keys.map((key) => {
		const width = ((LANE_WEIGHT[key] ?? 1) / total) * 100;
		const col = { key, left, width };
		left += width;
		return col;
	});
}

// ───────── 時間の目盛り線 ─────────
// 正時は濃く、30 分・15 分は薄く（15 分刻みのスナップに対応）。縮尺が小さいときは細かい線を出さない。
export type LineLevel = 1 | 2 | 4;
export type LineKind = "hour" | "half" | "quarter";

/** 縮尺（px/時）→ 出す線の細かさ。1 = 正時だけ、2 = 30 分も、4 = 15 分も */
export function lineLevel(hourPx: number): LineLevel {
	if (!Number.isFinite(hourPx) || hourPx < 28) return 1;
	return hourPx < 64 ? 2 : 4;
}
/** 分（0:00 から）の線の種類。その細かさで描かない線は null */
export function lineKind(min: number, level: LineLevel): LineKind | null {
	if (min % 60 === 0) return "hour";
	if (level >= 2 && min % 30 === 0) return "half";
	if (level >= 4 && min % 15 === 0) return "quarter";
	return null;
}

/**
 * 目盛り線の背景を 1 枚のグラデーションにまとめる（--hpx ごとのタイル 1 枚。正時・30 分・15 分の位置を 1 つの背景の中に置く）。
 * 線ごとに別の background-size（hpx・hpx/2・hpx/4）で重ねると、小数の縮尺や CSS zoom で各層のタイルが別々に丸められ、
 * 同じ時刻の線が 1px ずれて二重に見える。1 枚にすれば、1 つの時刻に引かれる線は常に 1 本。
 */
export function linesGradient(level: LineLevel): string {
	const line = (v: string, at: string) => `var(${v}) ${at} calc(${at} + 1px), transparent calc(${at} + 1px)`;
	const stops: string[] = ["var(--tl-hour) 0 1px", "transparent 1px"];
	const pos = level === 4 ? [{ v: "--tl-quarter", at: "var(--hpx) / 4" }, { v: "--tl-half", at: "var(--hpx) / 2" }, { v: "--tl-quarter", at: "var(--hpx) * 3 / 4" }] : level === 2 ? [{ v: "--tl-half", at: "var(--hpx) / 2" }] : [];
	for (const p of pos) {
		stops.push(`transparent calc(${p.at})`);
		stops.push(line(p.v, `calc(${p.at})`));
	}
	return `linear-gradient(to bottom, ${stops.join(", ")})`;
}
