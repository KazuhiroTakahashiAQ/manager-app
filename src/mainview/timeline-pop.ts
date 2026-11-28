// タイムラインのバーの即時ポップアップ（ネイティブ title の遅延ツールチップの代わり）。DOM に触れない純関数。

export type Rect = { left: number; top: number; right: number; bottom: number };

/** 本文を見出し（1 行目）と残りに分ける。空行は詰める */
export function splitPop(text: string): { head: string; rest: string } {
	const lines = text.split("\n").map((l) => l.trimEnd());
	const head = lines.find((l) => l.trim()) ?? "";
	const i = lines.indexOf(head);
	return { head, rest: lines.slice(i + 1).filter((l) => l.trim()).join("\n") };
}

/**
 * ポップアップの左上座標。ポインタの右下に出し、画面端で切れるときは反対側へ寄せる。
 * ポップアップが画面より大きいときは左上（margin）に合わせる。
 */
export function placePopup(x: number, y: number, size: { w: number; h: number }, view: { w: number; h: number }, gap = 12, margin = 8): { left: number; top: number } {
	let left = x + gap;
	let top = y + gap;
	if (left + size.w > view.w - margin) left = x - gap - size.w;
	if (top + size.h > view.h - margin) top = y - gap - size.h;
	return { left: Math.max(margin, Math.min(left, view.w - margin - size.w)), top: Math.max(margin, Math.min(top, view.h - margin - size.h)) };
}
