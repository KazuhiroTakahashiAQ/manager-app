// ダッシュボードの色分け（小分類）に使うクラス名。色は index.css の --seg-* / --sub-* が決める。

/** 実行状況のセッションの役割（mgr / システム / sub mgr）の枠のクラス */
export function runKindClass(kind: string): string {
	return /^[a-z]+$/.test(kind) ? `rk-${kind}` : "";
}
