// DailyNote（vault の DailyNote/YYYY-MM-DD.md。Manager/ の兄弟）の Goal 配下のタイムブロック行の読み書き。
// 書くのはこの機能の行だけ（shared/timeblock.ts の純関数）。今日の分だけ書き、過去日は読むだけ。毎回ファイルを読み直して
// 適用するので、外（Obsidian など）で編集されていても壊さない。一時ファイル + rename で書く（途中で切れても元のまま）。
// 注意: vault の guard-write hook は Claude Code のツール呼び出しにだけ効く。このプロセスの書き込みは対象外。

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { appendHeadingToNote } from "./notes";
import { parseLink } from "../shared/notelink";
import { addBlock, parseBlocks, removeBlock, updateBlock, type BlockKey, type TimeBlock } from "../shared/timeblock";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const dailyNotePath = (managerDir: string, date: string): string => join(managerDir, "..", "DailyNote", `${date}.md`);

export type BlocksView = { blocks: TimeBlock[]; exists: boolean; hasGoal: boolean };

export function readTimeBlocks(managerDir: string, date: string): BlocksView {
	if (!DATE_RE.test(date)) return { blocks: [], exists: false, hasGoal: false };
	const path = dailyNotePath(managerDir, date);
	if (!existsSync(path)) return { blocks: [], exists: false, hasGoal: false };
	try {
		const md = readFileSync(path, "utf-8");
		return { blocks: parseBlocks(md).map(({ start, end, title, done }) => ({ start, end, title, done })), exists: true, hasGoal: /^##\s+Goal\s*$/m.test(md) };
	} catch {
		return { blocks: [], exists: true, hasGoal: false };
	}
}

export type EditReq = { date: string; op: "add" | "update" | "remove"; key?: BlockKey; to?: { start: string; end: string; title: string } };
/** notice: ノートに見出しを追記したときの通知（追記の失敗は ok に影響しない。DailyNote の保存が先） */
export type EditRes = { ok: boolean; reason?: string; blocks: TimeBlock[]; notice?: string };

/** 今日の DailyNote だけ書く。today は呼び出し側が渡す（テストしやすいように） */
export function editTimeBlock(managerDir: string, req: EditReq, today: string): EditRes {
	const fail = (reason: string): EditRes => ({ ok: false, reason, blocks: readTimeBlocks(managerDir, req.date).blocks });
	if (!DATE_RE.test(req.date)) return fail("日付が不正");
	if (req.date !== today) return fail("過去日（今日以外）は読み取りのみ");
	const path = dailyNotePath(managerDir, req.date);
	let md = "";
	try {
		md = existsSync(path) ? readFileSync(path, "utf-8") : "";
	} catch (e) {
		return fail(`DailyNote を読めない: ${String(e)}`);
	}
	const r =
		req.op === "add" && req.to
			? addBlock(md, req.to)
			: req.op === "update" && req.key && req.to
				? updateBlock(md, req.key, req.to)
				: req.op === "remove" && req.key
					? removeBlock(md, req.key)
					: ({ ok: false, reason: "要求が不正" } as const);
	if (!r.ok) return fail(r.reason);
	try {
		mkdirSync(dirname(path), { recursive: true });
		const tmp = `${path}.manager-tmp`;
		writeFileSync(tmp, r.md);
		renameSync(tmp, path);
	} catch (e) {
		return fail(`書けなかった: ${String(e)}`);
	}
	return { ok: true, blocks: readTimeBlocks(managerDir, req.date).blocks, notice: headingNotice(managerDir, req) };
}

/**
 * 保存した `[[ノート#見出し]]` の見出しがノートに無ければ、ノート末尾へ追記する（ノートは作らない）。
 * 追加と、タイトルが変わった更新のときだけ。時間だけの変更では触らない。失敗しても DailyNote の保存は済んでいる。
 */
function headingNotice(managerDir: string, req: EditReq): string | undefined {
	if (!req.to || req.op === "remove" || (req.op === "update" && req.key?.title === req.to.title)) return undefined;
	const lk = parseLink(req.to.title);
	if (!lk.heading || !lk.note) return undefined;
	const r = appendHeadingToNote(join(managerDir, ".."), lk.note, lk.heading);
	if (r.status === "appended") return `「${lk.note}」に \`## ${lk.heading}\` を追記した`;
	if (r.status === "error") return `「${lk.note}」に見出しを追記できなかった（${r.reason ?? ""}）。DailyNote の行は保存済み`;
	return undefined;
}
