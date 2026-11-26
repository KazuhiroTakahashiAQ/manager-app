// ダッシュボードのカードの並び（最大 2 列）。DOM に触れない純関数。
// 保存値は JSON の「列の配列（各列はカード ID の配列）」。壊れた値は既定、未知の ID は捨て、欠けた ID は補う。

/** 既定の並び（上から）。段階的に増えても、保存値に無い ID は補完される */
export const CARD_IDS = ["selfmgr", "gantt", "brief", "runs", "running", "agents"] as const;
export const MAX_COLS = 2;
export type Layout = string[][];

export const defaultLayout = (ids: readonly string[] = CARD_IDS): Layout => [[...ids]];

/** 空の列を除き、列は最大 MAX_COLS。1 列も無ければ空配列（呼び出し側が既定にする） */
export function normalize(layout: Layout): Layout {
	return layout.filter((c) => c.length > 0).slice(0, MAX_COLS);
}

/** 保存値 → 並び。未知・重複は捨て、欠けた ID は（既定の順で）左列の末尾に足す */
export function parseLayout(raw: string | null | undefined, ids: readonly string[] = CARD_IDS): Layout {
	let v: unknown;
	try {
		v = raw ? JSON.parse(raw) : null;
	} catch {
		return defaultLayout(ids);
	}
	if (!Array.isArray(v) || v.length === 0 || v.length > MAX_COLS || !v.every((c) => Array.isArray(c))) return defaultLayout(ids);
	const known = new Set(ids);
	const seen = new Set<string>();
	const cols: Layout = (v as unknown[][]).map((c) =>
		c.filter((id): id is string => {
			if (typeof id !== "string" || !known.has(id) || seen.has(id)) return false;
			seen.add(id);
			return true;
		}),
	);
	const out = normalize(cols);
	if (out.length === 0) return defaultLayout(ids);
	out[0]!.push(...ids.filter((id) => !seen.has(id)));
	return out;
}

export const serializeLayout = (layout: Layout): string => JSON.stringify(normalize(layout));

/**
 * カード id を toCol 列の toIndex 番目へ動かす（toIndex は動かすカードを除いた列の中での位置。範囲外は端に丸める）。
 * toCol が列の数と同じなら新しい列を作る（最大 MAX_COLS）。空になった列は消える。元の配列は変えない。
 */
export function moveCard(layout: Layout, id: string, toCol: number, toIndex: number): Layout {
	const cols = layout.map((c) => c.filter((x) => x !== id));
	if (!layout.some((c) => c.includes(id))) return layout.map((c) => [...c]);
	const col = Math.max(0, Math.min(toCol, cols.length, MAX_COLS - 1));
	if (col === cols.length) cols.push([]);
	const at = Math.max(0, Math.min(toIndex, cols[col]!.length));
	cols[col]!.splice(at, 0, id);
	return normalize(cols);
}

/** 狭い幅では 1 列に畳む（左列 → 右列の順） */
export const collapseTo1 = (layout: Layout): Layout => [layout.flat()];
