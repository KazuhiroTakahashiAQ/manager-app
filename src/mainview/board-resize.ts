// 2 枚の行の左右の幅比をドラッグで変える（行の真ん中の縦ハンドル）。ダブルクリックで 50:50。
// 比のモデルは board-layout.ts（pairKey / ratioFromPointer）。ここは DOM の操作だけ。離したときだけ commit する。

import { pairKey, ratioFromPointer } from "./board-layout";

type Opts = {
	root: HTMLElement;
	enabled: () => boolean;
	/** 離したとき・ダブルクリックしたとき。キー（左ID|右ID）と新しい比を受け取って保存・描き直す。0.5 に戻したときも呼ぶ */
	commit: (key: string, ratio: number) => void;
	/** つかんでいる間は true（盤面の描き直しを止める） */
	onState: (dragging: boolean) => void;
};

export const rowTemplate = (r: number): string => `minmax(0, ${r}fr) minmax(0, ${1 - r}fr)`;
export const handleLeft = (r: number): string => `calc((100% - 12px) * ${r} + 6px)`;

/** 行の HTML に差し込むハンドル */
export const handleHtml = (row: readonly string[], r: number): string =>
	`<div class="bresize" data-bresize="${pairKey(row)}" style="left:${handleLeft(r)}" title="ドラッグで左右の幅を調整（ダブルクリックで 50:50）"></div>`;

export function initBoardResize(o: Opts) {
	o.root.addEventListener("dblclick", (e) => {
		const h = (e.target as HTMLElement).closest<HTMLElement>("[data-bresize]");
		if (!h || !o.enabled()) return;
		o.commit(h.dataset["bresize"]!, 0.5);
	});
	o.root.addEventListener("pointerdown", (e) => {
		if (e.button !== 0 || !o.enabled()) return;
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
}
