// 2 枚の行の左右の幅比をドラッグで変える（行の真ん中の縦ハンドル）。ダブルクリックで 50:50。
// 比のモデルは board-layout.ts（pairKey / ratioFromPointer）。ここは DOM の操作だけ。離したときだけ commit する。

import { clampHeight, MIN_HEIGHT, pairKey, ratioFromPointer, rowKey } from "./board-layout";

type Opts = {
	root: HTMLElement;
	enabled: () => boolean;
	/** 離したとき・ダブルクリックしたとき。キー（左ID|右ID）と新しい比を受け取って保存・描き直す。0.5 に戻したときも呼ぶ */
	commit: (key: string, ratio: number) => void;
	/** つかんでいる間は true（盤面の描き直しを止める） */
	onState: (dragging: boolean) => void;
	/** 行の高さ。px、null は自動に戻す。1 列でも有効 */
	commitHeight: (key: string, height: number | null) => void;
};

export const rowTemplate = (r: number): string => `minmax(0, ${r}fr) minmax(0, ${1 - r}fr)`;
export const handleLeft = (r: number): string => `calc((100% - 12px) * ${r} + 6px)`;

/** 行の HTML に差し込むハンドル */
export const handleHtml = (row: readonly string[], r: number): string =>
	`<div class="bresize" data-bresize="${pairKey(row)}" style="left:${handleLeft(r)}" title="ドラッグで左右の幅を調整（ダブルクリックで 50:50）"></div>`;

/** 行の下端のハンドル（行の高さ。行の外＝行間の隙間に置く） */
export const heightHandleHtml = (row: readonly string[]): string =>
	`<div class="bhres" data-bhres="${rowKey(row)}" title="ドラッグで高さを調整（ダブルクリックで自動）"></div>`;

export function initBoardResize(o: Opts) {
	let lastHeightDrag = 0;
	o.root.addEventListener("dblclick", (e) => {
		const hh = (e.target as HTMLElement).closest<HTMLElement>("[data-bhres]");
		// 直前にドラッグで高さを変えたなら、離したときの click が dblclick になっても自動に戻さない
		if (hh) return void (Date.now() - lastHeightDrag > 600 && o.commitHeight(hh.dataset["bhres"]!, null));
		const h = (e.target as HTMLElement).closest<HTMLElement>("[data-bresize]");
		if (!h || !o.enabled()) return;
		o.commit(h.dataset["bresize"]!, 0.5);
	});
	o.root.addEventListener("pointerdown", (e) => {
		if (e.button !== 0) return;
		const hh = (e.target as HTMLElement).closest<HTMLElement>("[data-bhres]");
		if (hh?.parentElement) return heightDrag(e, hh, hh.parentElement);
		if (!o.enabled()) return;
		const h = (e.target as HTMLElement).closest<HTMLElement>("[data-bresize]");
		const row = h?.parentElement;
		if (!h || !row) return;
		e.preventDefault();
		e.stopPropagation();
		const key = h.dataset["bresize"]!;
		let ratio = 0;
		let moved = false;
		o.onState(true);
		h.classList.add("on");
		const move = (ev: PointerEvent) => {
			const b = row.getBoundingClientRect();
			ratio = ratioFromPointer(ev.clientX, b.left, b.width);
			moved = true;
			row.style.gridTemplateColumns = rowTemplate(ratio);
			h.style.left = handleLeft(ratio);
		};
		const end = (apply: boolean) => {
			window.removeEventListener("pointermove", move);
			window.removeEventListener("pointerup", up);
			window.removeEventListener("pointercancel", cancel);
			h.classList.remove("on");
			if (apply && moved) o.commit(key, ratio);
			o.onState(false);
		};
		const up = () => end(true);
		const cancel = () => end(false);
		window.addEventListener("pointermove", move);
		window.addEventListener("pointerup", up);
		window.addEventListener("pointercancel", cancel);
	});

	function heightDrag(e: PointerEvent, h: HTMLElement, row: HTMLElement) {
		e.preventDefault();
		e.stopPropagation();
		const key = h.dataset["bhres"]!;
		const y0 = e.clientY;
		// 開始時の実高さから連続して伸縮する（下限は、もともと下限より低い行ではその高さ。掴んだ瞬間に跳ばない）
		const h0 = row.getBoundingClientRect().height;
		const floor = Math.min(MIN_HEIGHT, Math.round(h0));
		let height = 0;
		let moved = false;
		const move = (ev: PointerEvent) => {
			if (!moved) {
				if (Math.abs(ev.clientY - y0) < 3) return; // ただのクリックでは何も変えない（描き直しもしない）
				moved = true;
				o.onState(true);
				h.classList.add("on");
			}
			height = Math.max(floor, clampHeight(h0 + ev.clientY - y0));
			row.classList.add("bfix");
			row.style.height = `${height}px`;
		};
		const end = (apply: boolean) => {
			window.removeEventListener("pointermove", move);
			window.removeEventListener("pointerup", up);
			window.removeEventListener("pointercancel", cancel);
			if (!moved) return;
			lastHeightDrag = Date.now();
			h.classList.remove("on");
			if (apply) o.commitHeight(key, height);
			o.onState(false);
		};
		const up = () => end(true);
		const cancel = () => end(false);
		window.addEventListener("pointermove", move);
		window.addEventListener("pointerup", up);
		window.addEventListener("pointercancel", cancel);
	}
}
