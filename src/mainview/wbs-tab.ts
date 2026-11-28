/** WBS の行と sub mgr のタブの対応、子のインデント幅（DOM に触れない。単体テストできる形） */

/** 深さ 1 段ごとのインデント（px） */
export const INDENT_STEP = 24;
/** 深くなりすぎて名前が潰れないよう、効かせる深さの上限 */
export const INDENT_MAX_DEPTH = 6;

export function indentPx(depth: number): number {
	const d = Number.isFinite(depth) ? Math.max(0, Math.floor(depth)) : 0;
	return Math.min(d, INDENT_MAX_DEPTH) * INDENT_STEP;
}

/** タスクのパスに対応する sub mgr（なければ undefined）。同じタスクに複数あれば先に開いたもの */
export function termForTask<T extends { kind: string; taskPath?: string | null }>(terms: readonly T[], path: string): T | undefined {
	return terms.find((t) => t.kind === "task" && !!t.taskPath && t.taskPath === path);
}

/**
 * WBS の各行の色を決める sub mgr（タブ）。rows は表示順（親の直後に子孫が続く）。
 * 規則: 親子で色が揃うよう、同じ系統（行の祖先〜自分）で最も上位のタブの色に統一する。
 * 親（ルート）にタブがあれば、子孫は独自のタブがあっても親の色。親にタブが無いときは、
 * 最初にタブを持つ祖先（または自分）の色を、その下の子孫が使う。上位にタブが無い行は無色（undefined）。
 */
export function colorTerms<T>(rows: readonly { path: string; depth: number }[], termFor: (path: string) => T | undefined): (T | undefined)[] {
	const chain: (T | undefined)[] = []; // 深さ d の行が使う色（祖先から引き継ぐ）
	return rows.map((r) => {
		const d = Math.max(0, r.depth);
		chain.length = d;
		const owner = (d > 0 ? chain[d - 1] : undefined) ?? termFor(r.path);
		chain[d] = owner;
		return owner;
	});
}
