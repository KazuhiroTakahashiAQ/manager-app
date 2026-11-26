// File タブの一覧の行クリックの扱い（純粋関数）。
// フォルダは単クリックで移動、ファイルは単クリックで選択・ダブルクリックで開く。
// ダブルクリックは自前で判定する（行の再描画で DOM が差し替わっても成立させ、移動直後の別の行を誤って開かない）。

export const DOUBLE_MS = 500;
export type RowAction = "enter" | "select" | "open";

export type LastClick = { path: string; at: number } | null;

export function isDouble(last: LastClick, path: string, now: number): boolean {
	return last !== null && last.path === path && now - last.at <= DOUBLE_MS;
}

export function rowAction(dir: boolean, double: boolean): RowAction {
	if (dir) return "enter";
	return double ? "open" : "select";
}
