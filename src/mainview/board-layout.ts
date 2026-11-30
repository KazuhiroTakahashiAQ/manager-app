// ダッシュボードのカードの並び（行 × 最大 2 列のグリッド）。DOM に触れない純関数。
// Layout は「行の配列（各行はカード ID が 1〜2 枚）」。1 枚だけの行は幅いっぱい（2 列分）、2 枚の行は左右に並ぶ。
// 保存値は {"v":2,"rows":[[…],[…]],"ratios":{"左ID|右ID":0.6},"heights":{"行のID|…":360}}（ratios・heights は任意）。旧形式（列の配列 [[左列…],[右列…]]）は読み込み時に行へ変換する。
// 壊れた値は既定、未知の ID は捨て、欠けた ID は（既定の順で）行を足して末尾へ補う。

/** 既定の並び（上から）。段階的に増えても、保存値に無い ID は補完される */
export const CARD_IDS = ["selfmgr", "gantt", "brief", "runs", "running", "agents"] as const;
export const MAX_COLS = 2;
export type Layout = string[][];

/** 既定は 1 枚ずつ 1 行（幅いっぱい）で縦に並ぶ */
export const defaultLayout = (ids: readonly string[] = CARD_IDS): Layout => ids.map((id) => [id]);

/** 空の行を除き、1 行は最大 MAX_COLS 枚（超えた分は次の行へ送る） */
export function normalize(layout: Layout): Layout {
	const out: Layout = [];
	for (const r of layout) for (let i = 0; i < r.length; i += MAX_COLS) out.push(r.slice(i, i + MAX_COLS));
	return out;
}

/** 旧形式（列ごと）→ 行。i 番目どうしを同じ行に組む（[[a,b,c],[d]] → [a,d] [b] [c]） */
export function colsToRows(cols: Layout): Layout {
	const n = Math.max(0, ...cols.map((c) => c.length));
	return Array.from({ length: n }, (_, i) => cols.map((c) => c[i]).filter((x): x is string => x !== undefined));
}

/** 保存値 → 並び。未知・重複は捨て、欠けた ID は 1 枚 1 行で末尾に足す */
export function parseLayout(raw: string | null | undefined, ids: readonly string[] = CARD_IDS): Layout {
	let v: unknown;
	try {
		v = raw ? JSON.parse(raw) : null;
	} catch {
		return defaultLayout(ids);
	}
	let rows: unknown[];
	const isArr2 = (x: unknown): x is unknown[][] => Array.isArray(x) && x.length > 0 && x.every((c) => Array.isArray(c));
	if (v && typeof v === "object" && !Array.isArray(v) && (v as { v?: unknown }).v === 2 && isArr2((v as { rows?: unknown }).rows)) {
		rows = (v as { rows: unknown[][] }).rows;
	} else if (isArr2(v) && v.length <= MAX_COLS) {
		rows = colsToRows(v as Layout); // 旧形式
	} else return defaultLayout(ids);
	const known = new Set(ids);
	const seen = new Set<string>();
	const cleaned: Layout = (rows as unknown[][]).map((r) =>
		r.filter((id): id is string => {
			if (typeof id !== "string" || !known.has(id) || seen.has(id)) return false;
			seen.add(id);
			return true;
		}),
	);
	const out = normalize(cleaned);
	if (out.length === 0) return defaultLayout(ids);
	out.push(...ids.filter((id) => !seen.has(id)).map((id) => [id]));
	return out;
}

export const serializeLayout = (layout: Layout, ratios: Ratios = {}, heights: Heights = {}, md: readonly string[] = [], terms: readonly string[] = []): string => {
	const rows = normalize(layout);
	const pr = pruneRatios(ratios, rows);
	const ph = pruneHeights(heights, rows);
	return JSON.stringify({ v: 2, rows, ...(Object.keys(pr).length ? { ratios: pr } : {}), ...(Object.keys(ph).length ? { heights: ph } : {}), ...(md.length ? { md } : {}), ...(terms.length ? { terms } : {}) });
};

/** 置き先。new: 行 at の位置に 1 枚だけの新しい行を作る / join: 行 row（1 枚だけの行）の左か右に入る */
export type Drop = { kind: "new"; at: number } | { kind: "join"; row: number; side: "left" | "right" };

/**
 * カード id を置き先へ動かす。行の番号は「動かすカードを除いた並び（空の行は詰める）」での番号。
 * join 先がすでに 2 枚なら、その下に新しい行を作る。範囲外は端へ。空になった行は消える。元の配列は変えない。
 */
export function moveCard(layout: Layout, id: string, to: Drop): Layout {
	if (!layout.some((r) => r.includes(id))) return layout.map((r) => [...r]);
	const rows = layout.map((r) => r.filter((x) => x !== id)).filter((r) => r.length > 0);
	if (to.kind === "join" && rows[to.row] && rows[to.row]!.length < MAX_COLS) {
		if (to.side === "left") rows[to.row]!.unshift(id);
		else rows[to.row]!.push(id);
	} else {
		const at = to.kind === "join" ? Math.min(to.row + 1, rows.length) : Math.max(0, Math.min(to.at, rows.length));
		rows.splice(at, 0, [id]);
	}
	return normalize(rows);
}

/** 行の位置（画面座標）。n は動かすカードを除いた枚数 */
export type RowBox = { top: number; bottom: number; left: number; right: number; n: number };

/**
 * ポインタ位置 → 置き先。rows は動かすカードを除いて空でない行を上から。
 * 1 枚だけの行は縦の中ほど 50% が join（x が行の中心より左なら left）、上下の縁 25% は前後の新しい行。
 * 2 枚の行は中心線より上なら前、下なら後ろ。行の外（隙間・上下）は最も近い境目に新しい行。
 */
export function pickDrop(rows: readonly RowBox[], x: number, y: number): Drop {
	if (rows.length === 0) return { kind: "new", at: 0 };
	for (let i = 0; i < rows.length; i++) {
		const r = rows[i]!;
		if (y < r.top || y > r.bottom) continue;
		const h = r.bottom - r.top;
		if (r.n < MAX_COLS && y >= r.top + h * 0.25 && y <= r.bottom - h * 0.25) return { kind: "join", row: i, side: x < (r.left + r.right) / 2 ? "left" : "right" };
		return { kind: "new", at: y < r.top + h / 2 ? i : i + 1 };
	}
	const next = rows.findIndex((r) => y < r.top);
	return { kind: "new", at: next === -1 ? rows.length : next };
}

/** 狭い幅では 1 列に畳む（行の左 → 右の順に 1 枚ずつ） */
export const collapseTo1 = (layout: Layout): Layout => layout.flat().map((id) => [id]);

// ───────── 行ごとの左右の幅比 ─────────
// 比は「左カードの幅 ÷ 行の幅」。2 枚の行だけが持ち、キーは「左ID|右ID」。
// D&D で組み合わせが変わった行（2 枚でなくなった・別の相手になった）の比は捨てられ、新しく 2 枚になった行は 50:50 から始まる。

export type Ratios = Record<string, number>;
export const MIN_RATIO = 0.25;
export const pairKey = (row: readonly string[]): string => `${row[0]}|${row[1]}`;
export const clampRatio = (r: number): number => Math.max(MIN_RATIO, Math.min(1 - MIN_RATIO, r));

/** 行の左右の比（無ければ 0.5）。2 枚でない行は 1 */
export const ratioOf = (row: readonly string[], ratios: Ratios): number => (row.length === 2 ? clampRatio(ratios[pairKey(row)] ?? 0.5) : 1);

/** 今の並びに存在する 2 枚行の組だけ残す。0.5 は持たない */
export function pruneRatios(ratios: Ratios, layout: Layout): Ratios {
	const out: Ratios = {};
	for (const r of layout) {
		if (r.length !== 2) continue;
		const v = ratios[pairKey(r)];
		if (typeof v === "number" && Number.isFinite(v) && Math.abs(clampRatio(v) - 0.5) > 1e-6) out[pairKey(r)] = clampRatio(v);
	}
	return out;
}

/** 保存値 → 比。ratios が無い・壊れていれば空（＝全部 50:50）。layout は parseLayout の結果 */
export function parseRatios(raw: string | null | undefined, layout: Layout): Ratios {
	try {
		const v = raw ? (JSON.parse(raw) as { ratios?: unknown }) : null;
		const r = v && typeof v === "object" && !Array.isArray(v) ? v.ratios : null;
		if (!r || typeof r !== "object" || Array.isArray(r)) return {};
		const clean: Ratios = {};
		for (const [k, x] of Object.entries(r as Record<string, unknown>)) if (typeof x === "number" && Number.isFinite(x)) clean[k] = x;
		return pruneRatios(clean, layout);
	} catch {
		return {};
	}
}

/** 左カード幅の比を、行の画面座標とポインタ x から求める（行の gap 分を除く） */
export const ratioFromPointer = (x: number, left: number, width: number, gap = 12): number => clampRatio((x - left - gap / 2) / Math.max(1, width - gap));

// ───────── 行ごとの高さ ─────────
// 行の高さ（px）。キーは行のカード ID を「|」でつないだもの（1 枚行は ID だけ）。無ければ自動（内容に合わせる）。
// 狭い幅（1 列）では 1 枚ずつの行になり、キーは ID 単独。保存した並びの行と、1 枚ずつの行のどちらにも当たらないキーは捨てる。

export type Heights = Record<string, number>;
export const MIN_HEIGHT = 120;
export const MAX_HEIGHT = 3000;
export const rowKey = (row: readonly string[]): string => row.join("|");
export const clampHeight = (h: number): number => Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, Math.round(h)));

/** 並びに存在する行（広い幅の行・1 列に畳んだ行）のキーだけ残す。自動（無指定）は持たない */
export function pruneHeights(heights: Heights, layout: Layout): Heights {
	const valid = new Set([...layout.map(rowKey), ...layout.flat()]);
	const out: Heights = {};
	for (const [k, v] of Object.entries(heights)) if (valid.has(k) && typeof v === "number" && Number.isFinite(v)) out[k] = clampHeight(v);
	return out;
}

/** 保存値 → 高さ。無い・壊れていれば空（＝全部自動） */
export function parseHeights(raw: string | null | undefined, layout: Layout): Heights {
	try {
		const v = raw ? (JSON.parse(raw) as { heights?: unknown }) : null;
		const h = v && typeof v === "object" && !Array.isArray(v) ? v.heights : null;
		if (!h || typeof h !== "object" || Array.isArray(h)) return {};
		return pruneHeights(h as Heights, layout);
	} catch {
		return {};
	}
}

/**
 * 高さ未固定の 2 枚行の初期（自動）の高さ。2 枚の内容高のうち低い方に合わせ、下限は MIN_HEIGHT。
 * 低い方が下限より小さくても、高い方の内容高を超えない（両方とも低いときは高い方＝自然な高さ）。
 * 2 枚でない行は null（内容に合わせる）。
 */
export function autoRowHeight(contentHeights: readonly number[]): number | null {
	if (contentHeights.length !== 2 || contentHeights.some((h) => !Number.isFinite(h) || h < 0)) return null;
	const [small, big] = [Math.min(...contentHeights), Math.max(...contentHeights)] as [number, number];
	return Math.ceil(Math.min(Math.max(small, MIN_HEIGHT), big));
}


/**
 * 内容の下端（px）。高さが 0 の子（display:none の折りたたまれた本体など）は数えない。
 * 折りたたんだカードでは見出しの下端になる。表示されている子が無ければ 0。
 */
export const contentBottom = (children: readonly { top: number; height: number }[]): number =>
	children.reduce((m, c) => (c.height > 0 ? Math.max(m, c.top + c.height) : m), 0);

/**
 * 2 枚行の自動の高さ（折りたたみを考慮）。折りたたんだカードは「低い方」の比較に入れない。
 * - 両方開いている: 低い方（autoRowHeight）
 * - 片方だけ開いている: 開いている方の内容高（折りたたんだ側に引きずられて潰れない）
 * - 両方たたんでいる: 見出しの高い方（下限 MIN_HEIGHT は掛けない。たたんだら詰まる）
 * 2 枚でなければ null。
 */
export function autoRowHeightFolded(cards: readonly { h: number; folded: boolean }[]): number | null {
	if (cards.length !== 2 || cards.some((c) => !Number.isFinite(c.h) || c.h < 0)) return null;
	const open = cards.filter((c) => !c.folded);
	if (open.length === 2) return autoRowHeight(open.map((c) => c.h));
	if (open.length === 1) return Math.ceil(open[0]!.h);
	return Math.ceil(Math.max(...cards.map((c) => c.h)));
}

/**
 * 行の高さの固定を解く（開閉の操作で、固定した高さにカードが閉じ込められないようにする）。
 * 固定が無ければ同じ参照を返す（保存・再描画は不要）。
 */
export function clearHeight(heights: Heights, key: string): Heights {
	if (!(key in heights)) return heights;
	const { [key]: _drop, ...rest } = heights;
	return rest;
}

// ───────── md ファイルのカード（ドロップで追加。読み取り専用） ─────────
// カード ID は `md:<絶対パス>`。開いている md の一覧は保存値の md（パスの配列）に持ち、並びは rows に同じ ID で入る。

export const MD_PREFIX = "md:";
export const mdId = (path: string): string => `${MD_PREFIX}${path}`;
export const isMdId = (id: string): boolean => id.startsWith(MD_PREFIX);
export const mdPathOf = (id: string): string => id.slice(MD_PREFIX.length);
/** ドロップを受ける md か（絶対パス・.md） */
export const isMdPath = (p: string): boolean => p.startsWith("/") && /\.md$/i.test(p);

/** 保存値 → 開いている md のパス（重複・不正は捨てる） */
export function parseMdCards(raw: string | null | undefined): string[] {
	try {
		const v = raw ? (JSON.parse(raw) as { md?: unknown }) : null;
		const m = v && typeof v === "object" && !Array.isArray(v) ? v.md : null;
		return Array.isArray(m) ? [...new Set(m.filter((x): x is string => typeof x === "string" && isMdPath(x)))] : [];
	} catch {
		return [];
	}
}

/** カードを置き先へ。無ければ末尾に足してから動かす。すでにあれば動かすだけ（再ドロップは位置を変えて前に出す） */
export function addCardAt(layout: Layout, id: string, to: Drop): Layout {
	const has = layout.some((r) => r.includes(id));
	return moveCard(has ? layout : [...layout.map((r) => [...r]), [id]], id, to);
}

/** カードを消す（空になった行も消える） */
export const removeCard = (layout: Layout, id: string): Layout => normalize(layout.map((r) => r.filter((x) => x !== id)));

// ───────── ターミナルの読み取りミラーカード（ドロップで追加。入力なし） ─────────
// カード ID は `term:<ターミナル id>`。開いているターミナルの id の一覧は保存値の terms に持つ（md の一覧と同じ流儀）。

export const TERM_PREFIX = "term:";
export const termCardId = (id: string): string => `${TERM_PREFIX}${id}`;
export const isTermCardId = (id: string): boolean => id.startsWith(TERM_PREFIX);
export const termIdOf = (cardId: string): string => cardId.slice(TERM_PREFIX.length);

/** 保存値 → 開いているターミナルカードの id（重複・空・長すぎるものは捨てる） */
export function parseTermCards(raw: string | null | undefined): string[] {
	try {
		const v = raw ? (JSON.parse(raw) as { terms?: unknown }) : null;
		const m = v && typeof v === "object" && !Array.isArray(v) ? v.terms : null;
		return Array.isArray(m) ? [...new Set(m.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 300))] : [];
	} catch {
		return [];
	}
}
