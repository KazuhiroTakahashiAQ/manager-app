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
