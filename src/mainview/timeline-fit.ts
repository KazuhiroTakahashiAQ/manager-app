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

/** 基本の表示範囲（分）の外にかかる項目の数。a・b は 0:00 からの分。範囲をまたぐ項目は両方に数える */
export function outsideCounts(spans: readonly { a: number; b: number }[], from = VIEW_FROM, to = VIEW_TO): { before: number; after: number } {
	let before = 0;
	let after = 0;
	for (const s of spans) {
		if (s.a < from * 60) before++;
		if (s.b > to * 60) after++;
	}
	return { before, after };
}

/** スクロール位置（開始 0:00 からの時間数）→ scrollTop(px)。縮尺が変わっても同じ時刻が先頭に来る */
export const scrollTopFor = (hours: number, hourPx: number): number => Math.max(0, Math.round(hours * hourPx));
/** scrollTop(px) → 時間数。縮尺が不正なら基本の先頭（6:00） */
export const hoursFromScroll = (scrollTop: number, hourPx: number): number => (hourPx > 0 && Number.isFinite(scrollTop) ? scrollTop / hourPx : VIEW_FROM);

export const beforeLabel = (n: number): string => `${VIEW_FROM}:00 より前に ${n} 件`;
export const afterLabel = (n: number): string => `${VIEW_TO}:00 以降に ${n} 件`;
