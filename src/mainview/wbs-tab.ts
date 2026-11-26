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
