// ノートの見出しを読む（タイムブロックの [[ノート#見出し]] の候補用）。読み取りだけで、ノートは作らない・書かない。
// ノートの解決は Obsidian の規則（shared/notelink.ts の resolveNote）。vault 全体の .md の一覧を 60 秒だけ控える。

import { readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "fs";
import { join, relative } from "path";
import { extractHeadings, resolveNote, withHeadingAppended } from "../shared/notelink";

const SKIP = new Set([".git", ".obsidian", ".trash", "node_modules", ".gemini"]);
const TTL = 60_000;
const MAX_BYTES = 2 * 1024 * 1024;
let cache: { root: string; at: number; files: string[] } | null = null;

/** vault 相対パスの .md 一覧（隠しディレクトリと node_modules は除く） */
export function listNotes(vaultRoot: string, now = Date.now()): string[] {
	if (cache && cache.root === vaultRoot && now - cache.at < TTL) return cache.files;
	const files: string[] = [];
	const walk = (dir: string) => {
		let names: string[] = [];
		try {
			names = readdirSync(dir);
		} catch {
			return;
		}
		for (const n of names) {
			if (SKIP.has(n) || n.startsWith(".")) continue;
			const p = join(dir, n);
			if (n.toLowerCase().endsWith(".md")) files.push(relative(vaultRoot, p));
			else if (!n.includes(".")) walk(p);
			else {
				try {
					if (statSync(p).isDirectory()) walk(p);
				} catch {}
			}
		}
	};
	walk(vaultRoot);
	cache = { root: vaultRoot, at: now, files };
	return files;
}

export type NoteHeadings = { found: boolean; path: string; headings: string[] };

/** ノート名（| と # 以降は無視）→ 見つかったノートの見出し。DailyNote に近いノートを優先 */
export function noteHeadings(vaultRoot: string, name: string): NoteHeadings {
	const rel = resolveNote(listNotes(vaultRoot), name, "DailyNote");
	if (!rel) return { found: false, path: "", headings: [] };
	try {
		const abs = join(vaultRoot, rel);
		if (statSync(abs).size > MAX_BYTES) return { found: true, path: rel, headings: [] };
		return { found: true, path: rel, headings: extractHeadings(readFileSync(abs, "utf-8")) };
	} catch {
		return { found: true, path: rel, headings: [] };
	}
}

export const resetNoteIndex = (): void => {
	cache = null;
};

export type AppendResult = { status: "appended" | "exists" | "no-note" | "error"; path: string; reason?: string };

/**
 * `[[ノート#見出し]]` の見出しがノートに無ければ、ノート末尾に `## 見出し` を追記する（追記のみ。ノートは作らない・本文は変えない）。
 * ノートは noteHeadings と同じ Obsidian の規則で vault 内から探す。一時ファイルに書いて rename。
 * 同期処理なので、同じ見出しを続けて確定しても 2 回目は「すでにある」になり、二重に追記されない。
 */
export function appendHeadingToNote(vaultRoot: string, name: string, heading: string): AppendResult {
	const rel = resolveNote(listNotes(vaultRoot), name, "DailyNote");
	if (!rel) return { status: "no-note", path: "" };
	const abs = join(vaultRoot, rel);
	try {
		const md = readFileSync(abs, "utf-8");
		const next = withHeadingAppended(md, heading);
		if (next === null) return { status: "exists", path: rel };
		const tmp = `${abs}.manager-tmp`;
		writeFileSync(tmp, next);
		renameSync(tmp, abs);
		return { status: "appended", path: rel };
	} catch (e) {
		return { status: "error", path: rel, reason: String(e) };
	}
}
