// File タブの列幅・ツリー幅（ドラッグで変える）。DOM に触れない純関数だけ。保存値が空・壊れていれば既定。

export type ColKey = "mtime" | "birth" | "kind" | "size" | "tree";
export type Cols = Record<ColKey, number>;

export const COLS_KEY = "fileCols";
export const COL_DEFAULT: Cols = { mtime: 130, birth: 130, kind: 110, size: 72, tree: 190 };
export const COL_MIN: Cols = { mtime: 70, birth: 70, kind: 50, size: 44, tree: 100 };
export const COL_MAX: Cols = { mtime: 300, birth: 300, kind: 300, size: 200, tree: 420 };

export function clampCol(key: ColKey, w: number): number {
	if (!Number.isFinite(w)) return COL_DEFAULT[key];
	return Math.min(COL_MAX[key], Math.max(COL_MIN[key], Math.round(w)));
}

/** 保存値（JSON）→ 幅。キーごとに、数値でなければ既定 */
export function parseCols(raw: string | null): Cols {
	const out = { ...COL_DEFAULT };
	if (raw == null || raw.trim() === "") return out;
	try {
		const v = JSON.parse(raw) as Record<string, unknown>;
		if (v && typeof v === "object") {
			for (const k of Object.keys(out) as ColKey[]) if (typeof v[k] === "number") out[k] = clampCol(k, v[k] as number);
		}
	} catch {
		/* 既定 */
	}
	return out;
}

export const serializeCols = (c: Cols) => JSON.stringify(c);
