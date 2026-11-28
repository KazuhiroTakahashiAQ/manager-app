// ダッシュボードのカードをつかんで動かす（Trello のカンバン風）。pointer events による自前実装（WebView で HTML5 DnD は不安定なため）。
// - つかむ場所はカードの見出し（h2）。ボタン・リンク・入力は除く。5px 動いたら始まる。
// - つかんだカードは浮く（影・やや傾き・半透明）。元の場所と移動先には点線の空きスロットを出す。
// - 配置はグリッド（行 × 最大 2 列）。1 枚だけの行は幅いっぱい。他のカードの中ほどに持っていくとその左右に並び、
//   行の上下の縁・行の間に持っていくと新しい行になる（置き先の判定は board-layout.ts の pickDrop）。3 列目は作れない。
// - 端でオートスクロール。Esc / pointercancel で取り消し。離したときだけ commit する。
// 並びのモデルは board-layout.ts（純関数）。ここは DOM の操作だけ。

import { isHalfRow, moveCard, pickDrop, type Drop, type Layout, type RowBox } from "./board-layout";

type Opts = {
	root: HTMLElement;
	/** 1 枚だけの行でも幅いっぱいにするカードか（それ以外の 1 枚行は半幅で左寄せ） */
	isFull: (id: string) => boolean;
	layout: () => Layout;
	enabled: () => boolean;
	/** 離したとき。新しい並びを受け取って保存・描き直す */
	commit: (next: Layout) => void;
	/** つかんでいる間は true（盤面の描き直しを止める） */
	onState: (dragging: boolean) => void;
};

const THRESHOLD = 5;
const EDGE = 56;
const MAX_PH = 240;
const SKIP = "button, a, label, input, select, textarea, [data-gresize]";

export function initBoardDnd(o: Opts) {
	let suppress = false;
	o.root.addEventListener(
		"click",
		(e) => {
			if (!suppress) return;
			e.stopPropagation();
			e.preventDefault();
		},
		true,
	);

	o.root.addEventListener("pointerdown", (e) => {
		if (e.button !== 0 || !o.enabled()) return;
		const t = e.target as HTMLElement;
		if (t.closest(SKIP)) return;
		const h2 = t.closest("h2");
		const card = h2?.parentElement;
		if (!h2 || !card || !card.matches(".brow > section[data-key]")) return;
		arm(e, card as HTMLElement);
	});

	function arm(down: PointerEvent, card: HTMLElement) {
		const sx = down.clientX;
		const sy = down.clientY;
		let started = false;
		let ph: HTMLElement;
		let base = { left: 0, top: 0 };
		let grab = { x: 0, y: 0 };
		let px = sx;
		let py = sy;
		let raf = 0;
		const id = card.dataset["key"]!;
		let drop: Drop | null = null;
		let shown = "";
		const wrap = () => o.root.querySelector<HTMLElement>(".bcols")!;
		const rowEls = () => [...wrap().querySelectorAll<HTMLElement>(":scope > .brow")];
		const sections = new Map<string, HTMLElement>();

		/** プレビューの並びに合わせて、既存のカード要素と空きスロットを行へ組み直す（動かすカード自体は浮いたまま） */
		const show = (layout: Layout) => {
			const key = JSON.stringify(layout);
			if (key === shown) return;
			shown = key;
			rowEls().forEach((r) => r.remove());
			for (const r of layout) {
				const row = document.createElement("div");
				row.className = `brow n${r.length}${isHalfRow(r, false, o.isFull) ? " half" : ""}`;
				for (const x of r) {
					const el = x === id ? ph : sections.get(x);
					if (el) row.appendChild(el);
				}
				wrap().appendChild(row);
			}
		};

		const place = () => {
			card.style.transform = `translate(${px - grab.x - base.left}px, ${py - grab.y - base.top}px) rotate(2deg)`;
			// 空きスロットだけの行は数えない（＝ moveCard が見る「動かすカードを除いた並び」の行と対応する）
			const boxes: RowBox[] = [];
			for (const r of rowEls()) {
				const n = [...r.children].filter((el) => el !== ph).length;
				if (n === 0) continue;
				const b = r.getBoundingClientRect();
				boxes.push({ top: b.top, bottom: b.bottom, left: b.left, right: b.right, n });
			}
			drop = pickDrop(boxes, px, py);
			show(moveCard(o.layout(), id, drop));
		};

		const tick = () => {
			const r = o.root.getBoundingClientRect();
			const speed = py < r.top + EDGE ? -Math.ceil((r.top + EDGE - py) / 4) : py > r.bottom - EDGE ? Math.ceil((py - (r.bottom - EDGE)) / 4) : 0;
			if (speed) {
				o.root.scrollTop += speed;
				place();
			}
			raf = requestAnimationFrame(tick);
		};

		const begin = () => {
			started = true;
			o.onState(true);
			const rect = card.getBoundingClientRect();
			grab = { x: sx - rect.left, y: sy - rect.top };
			o.root.querySelectorAll<HTMLElement>(".brow > section[data-key]").forEach((el) => sections.set(el.dataset["key"]!, el));
			wrap().classList.add("bdrag");
			o.root.classList.add("bdragging");
			ph = document.createElement("div");
			ph.className = "bph";
			ph.style.height = `${Math.min(rect.height, MAX_PH)}px`;
			card.before(ph);
			card.style.width = `${rect.width}px`;
			card.classList.add("bfloat");
			card.style.left = "0px";
			card.style.top = "0px";
			wrap().appendChild(card); // 行の外へ出す（固定配置なので流れには影響しない）
			const b = card.getBoundingClientRect(); // 固定配置の原点（祖先の影響があっても補正できる）
			base = { left: b.left, top: b.top };
			document.addEventListener("keydown", key, true);
			raf = requestAnimationFrame(tick);
			place();
		};

		const finish = (apply: boolean) => {
			window.removeEventListener("pointermove", move);
			window.removeEventListener("pointerup", up);
			window.removeEventListener("pointercancel", cancel);
			if (!started) return;
			cancelAnimationFrame(raf);
			document.removeEventListener("keydown", key, true);
			const next = apply && drop ? moveCard(o.layout(), id, drop) : null;
			card.classList.remove("bfloat");
			card.style.cssText = "";
			wrap().classList.remove("bdrag");
			o.root.classList.remove("bdragging");
			suppress = true;
			setTimeout(() => (suppress = false), 0);
			if (next) o.commit(next);
			o.onState(false);
		};

		const move = (e: PointerEvent) => {
			px = e.clientX;
			py = e.clientY;
			if (!started) {
				if (Math.hypot(px - sx, py - sy) < THRESHOLD) return;
				begin();
			} else place();
		};
		const up = () => finish(true);
		const cancel = () => finish(false);
		const key = (e: KeyboardEvent) => {
			if (e.key !== "Escape") return;
			e.stopPropagation();
			finish(false);
		};
		window.addEventListener("pointermove", move);
		window.addEventListener("pointerup", up);
		window.addEventListener("pointercancel", cancel);
	}
}
