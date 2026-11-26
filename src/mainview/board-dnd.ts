// ダッシュボードのカードをつかんで動かす（Trello のカンバン風）。pointer events による自前実装（WebView で HTML5 DnD は不安定なため）。
// - つかむ場所はカードの見出し（h2）。ボタン・リンク・入力は除く。5px 動いたら始まる。
// - つかんだカードは浮く（影・やや傾き・半透明）。元の場所と移動先には点線の空きスロットを出す。
// - 列は最大 2 列。1 列のときは、つかんでいる間だけ右に「ここに移動」の空き列を出す。
// - 端でオートスクロール。Esc / pointercancel で取り消し。離したときだけ commit する。
// 並びのモデルは board-layout.ts（純関数）。ここは DOM の操作だけ。

import { moveCard, type Layout } from "./board-layout";

type Opts = {
	root: HTMLElement;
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
		if (!h2 || !card || !card.matches(".bcol > section[data-key]")) return;
		arm(e, card as HTMLElement);
	});

	function arm(down: PointerEvent, card: HTMLElement) {
		const sx = down.clientX;
		const sy = down.clientY;
		let started = false;
		let ph: HTMLElement;
		let empty: HTMLElement | null = null;
		let base = { left: 0, top: 0 };
		let grab = { x: 0, y: 0 };
		let px = sx;
		let py = sy;
		let raf = 0;
		const cols = () => [...o.root.querySelectorAll<HTMLElement>(".bcols > .bcol")];

		const place = () => {
			card.style.transform = `translate(${px - grab.x - base.left}px, ${py - grab.y - base.top}px) rotate(2deg)`;
			// 移動先の列: 指の x を含む列、なければ中心がいちばん近い列
			const cs = cols();
			let col = cs.find((c) => {
				const r = c.getBoundingClientRect();
				return px >= r.left && px <= r.right;
			});
			col ??= cs.reduce((best, c) => {
				const r = c.getBoundingClientRect();
				const d = Math.abs(px - (r.left + r.width / 2));
				return d < best.d ? { c, d } : best;
			}, { c: cs[0]!, d: Infinity }).c;
			cs.forEach((c) => c.classList.toggle("bover", c === col));
			const others = [...col.children].filter((el): el is HTMLElement => el instanceof HTMLElement && el !== card && el !== ph && el.matches("section[data-key]"));
			const before = others.find((el) => {
				const r = el.getBoundingClientRect();
				return py < r.top + r.height / 2;
			});
			const want = before ?? null;
			let next = ph.nextElementSibling;
			if (next === card) next = card.nextElementSibling;
			if (ph.parentElement !== col || next !== want) {
				if (want) col.insertBefore(ph, want);
				else col.appendChild(ph);
			}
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
			const wrap = o.root.querySelector<HTMLElement>(".bcols")!;
			if (cols().length < 2) {
				empty = document.createElement("div");
				empty.className = "bcol bempty";
				empty.dataset["col"] = "1";
				empty.innerHTML = '<span>ここに移動</span>';
				wrap.appendChild(empty);
			}
			wrap.classList.add("bdrag");
			o.root.classList.add("bdragging");
			ph = document.createElement("div");
			ph.className = "bph";
			ph.style.height = `${Math.min(rect.height, MAX_PH)}px`;
			card.before(ph);
			card.style.width = `${rect.width}px`;
			card.classList.add("bfloat");
			card.style.left = "0px";
			card.style.top = "0px";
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
			let next: Layout | null = null;
			if (apply) {
				const cs = cols();
				const toCol = cs.findIndex((c) => c === ph.parentElement);
				let toIndex = 0;
				for (const el of ph.parentElement?.children ?? []) {
					if (el === ph) break;
					if (el !== card && el.matches("section[data-key]")) toIndex++;
				}
				if (toCol >= 0) next = moveCard(o.layout(), card.dataset["key"]!, toCol, toIndex);
			}
			ph.remove();
			empty?.remove();
			o.root.querySelector(".bcols")?.classList.remove("bdrag");
			cols().forEach((c) => c.classList.remove("bover"));
			o.root.classList.remove("bdragging");
			card.classList.remove("bfloat");
			card.style.cssText = "";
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
