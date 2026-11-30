// md カードの編集（vault 内の md だけ）。DOM・ファイルに触れない純関数。

/** p が root の中（root 自身は含まない）か。文字列だけで見る（シンボリックリンクの先は bun 側で realpath して確かめる） */
export function insideDir(root: string, p: string): boolean {
	if (!root.startsWith("/") || !p.startsWith("/")) return false;
	const r = root.replace(/\/+$/, "");
	return p.startsWith(`${r}/`) && !p.slice(r.length + 1).split("/").includes("..");
}

/** 編集できる md か（vault 内の絶対パスの .md） */
export const isEditableMd = (vaultRoot: string, p: string): boolean => /\.md$/i.test(p) && insideDir(vaultRoot, p);

/** 読み込み時のディスクの更新時刻と、保存直前のそれが同じか（ミリ秒未満の丸めは許す） */
export const sameMtime = (loaded: number, now: number): boolean => Math.abs(loaded - now) < 1;
