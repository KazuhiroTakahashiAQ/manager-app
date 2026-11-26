// worker の定義（Manager/.claude/agents/<name>.md）の frontmatter の model / effort だけを書き換える。
// 他の行・本文・順序・改行コードは変えない最小差分。書く前に再読込して競合（mtime の食い違い）を検出し、tmp → rename で書く。
// 書き込み先は Manager/.claude/agents/ 直下の *.md だけ。

import { existsSync, renameSync, statSync, readFileSync, writeFileSync } from "fs";
import { join, resolve, sep } from "path";

import { AGENT_EFFORTS, AGENT_MODELS } from "../shared/agent-options";

const FILE_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*\.md$/;
/** 既に frontmatter にある別の値（フルのモデル ID など）も受ける。安全な文字だけ */
const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._\-\[\]]{0,63}$/;

export const validFile = (name: string): boolean => FILE_RE.test(name);
export const validModel = (v: string): boolean => (AGENT_MODELS as readonly string[]).includes(v) || MODEL_RE.test(v);
/** effort は固定リストか、空（= 未指定。行を消す） */
export const validEffort = (v: string): boolean => v === "" || (AGENT_EFFORTS as readonly string[]).includes(v);

/**
 * frontmatter の `key: value` 行を置き換える。value が null なら行を消す。なければ（null でなければ）足す
 * （足す位置は after で指定した行の直後。なければ frontmatter の末尾）。frontmatter が無ければ null。
 * 同じ値なら元の文字列をそのまま返す。
 */
export function setFrontmatterKey(text: string, key: string, value: string | null, after?: string): string | null {
	const m = /^(---[ \t]*)(\r?\n)/.exec(text);
	if (!m) return null;
	const eol = m[2]!;
	// 行ごとに（改行コードごと）切る
	const parts = text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
	const isFence = (l: string) => /^---[ \t]*\r?\n?$/.test(l);
	let end = -1;
	for (let i = 1; i < parts.length; i++) {
		if (isFence(parts[i]!)) {
			end = i;
			break;
		}
	}
	if (end < 0) return null;
	const keyRe = new RegExp(`^${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*:`);
	const at = parts.findIndex((l, i) => i > 0 && i < end && keyRe.test(l));
	const lineEol = (l: string) => (l.endsWith("\r\n") ? "\r\n" : l.endsWith("\n") ? "\n" : "");
	if (at >= 0) {
		if (value === null) parts.splice(at, 1);
		else {
			const next = `${key}: ${value}${lineEol(parts[at]!) || eol}`;
			if (parts[at] === next) return text;
			parts[at] = next;
		}
		return parts.join("");
	}
	if (value === null) return text;
	let ins = end;
	if (after) {
		const afterRe = new RegExp(`^${after.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*:`);
		const ai = parts.findIndex((l, i) => i > 0 && i < end && afterRe.test(l));
		if (ai >= 0) ins = ai + 1;
	}
	// 直前の行が改行なしで終わっていたら（閉じの --- が最終行）改行を足す
	if (ins > 0 && !parts[ins - 1]!.endsWith("\n")) parts[ins - 1] += eol;
	parts.splice(ins, 0, `${key}: ${value}${eol}`);
	return parts.join("");
}

/** model / effort を両方そろえる（effort が "" なら行を消す）。frontmatter が無ければ null */
export function applyAgentSettings(text: string, model: string, effort: string): string | null {
	const a = setFrontmatterKey(text, "model", model);
	if (a === null) return null;
	return setFrontmatterKey(a, "effort", effort === "" ? null : effort, "model");
}

export type SaveAgentResult = { ok: boolean; error?: string; mtime?: number };

/** 書き換えの本体。managerDir は Manager/。mtime は画面が読んだときのもの（食い違えば競合） */
export function saveAgentSettings(managerDir: string, req: { file: string; model: string; effort: string; mtime: number }): SaveAgentResult {
	if (!validFile(req.file)) return { ok: false, error: "ファイル名が不正" };
	if (!validModel(req.model)) return { ok: false, error: "model の値が不正" };
	if (!validEffort(req.effort)) return { ok: false, error: "effort の値が不正" };
	const dir = resolve(managerDir, ".claude", "agents");
	const path = resolve(dir, req.file);
	if (!path.startsWith(dir + sep)) return { ok: false, error: "対象外のパス" };
	if (!existsSync(path)) return { ok: false, error: "ファイルがない" };
	try {
		const st = statSync(path);
		if (Math.abs(st.mtimeMs - req.mtime) > 1) return { ok: false, error: "ファイルが別の場所で更新されていた。読み込み直してからもう一度" };
		const text = readFileSync(path, "utf-8");
		const next = applyAgentSettings(text, req.model, req.effort);
		if (next === null) return { ok: false, error: "frontmatter がない" };
		if (next === text) return { ok: true, mtime: st.mtimeMs };
		const tmp = join(dir, `.${req.file}.tmp`);
		writeFileSync(tmp, next, { mode: st.mode & 0o777 });
		renameSync(tmp, path);
		return { ok: true, mtime: statSync(path).mtimeMs };
	} catch (e) {
		return { ok: false, error: `書けなかった: ${e instanceof Error ? e.message : e}` };
	}
}
