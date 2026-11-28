// タイムラインのバーをクリックしたときのジャンプ先（元データ）を決める。DOM に触れない純関数。
// 優先順位はテストで固定。ジャンプ先が無いバーは理由を返し、画面では「元データなし」とポップアップに出す（クリックできる印と事実を一致させる）。

export type Jump = { type: "doc" | "url" | "file" | "term" | "log"; target: string } | { type: "none"; reason: string };

const URL_RE = /https?:\/\/[^\s)）」』>"']+/;
const PATH_RE = /(?:~|\/Users)\/[^\s"'」』、。)）]+/;

/**
 * 活動の区間の元データ。1. タスクノート（存在するもの） 2. 要約にある URL 3. 要約にあるファイルパス
 * 4. 記録元の日別ファイル（state/activity/<日>.jsonl）。ほぼ全ての区間は 4 まで落ちて、必ず開ける。
 */
export function activityJump(a: { task: string; summary: string; app: string }, date: string, taskExists: (name: string) => boolean): Jump {
	if (a.task && taskExists(a.task)) return { type: "doc", target: `tasks/${a.task}.md` };
	const url = URL_RE.exec(a.summary)?.[0];
	if (url) return { type: "url", target: url };
	const path = PATH_RE.exec(a.summary)?.[0];
	if (path) return { type: "file", target: path };
	return { type: "log", target: `state/activity/${date}.jsonl` };
}

/** worker 稼働の元データ。呼んだ sub mgr のタブ（開いていれば）。無ければ理由つきで none */
export function workerJump(termId: string, termExists: (id: string) => boolean): Jump {
	if (termId && termExists(termId)) return { type: "term", target: termId };
	return { type: "none", reason: "呼んだセッション（タブ）はもう閉じている" };
}

/** 予定の元データ。1. Meet・会議リンク 2. メモ・録画などのリンク 3. calendar/upcoming.md（残っている範囲） 4. その日のブリーフ */
export function eventJump(e: { meet: string; links: { url: string }[] }, planInRange: boolean, briefExists: boolean, briefPath: string): Jump {
	if (e.meet) return { type: "url", target: e.meet };
	const l = e.links.find((x) => x.url);
	if (l) return { type: "url", target: l.url };
	if (planInRange) return { type: "doc", target: "calendar/upcoming.md" };
	if (briefExists) return { type: "doc", target: briefPath };
	return { type: "none", reason: "予定の元データ（calendar/upcoming.md）はこの日には残っていない" };
}

export const jumpLabel = (j: Jump): string =>
	j.type === "none"
		? `元データなし（${j.reason}）`
		: `クリックで開く: ${{ doc: "ノート", url: "リンク", file: "ファイル", term: "セッションのタブ", log: "記録元の日別ファイル" }[j.type]} ${j.target}`;
