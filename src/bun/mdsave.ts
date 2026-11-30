// md カードの編集の読み書き（vault 内の既存 md だけ）。
// 保存: 絶対パスの .md が vault 内（シンボリックリンクの先も vault 内）にあり、すでに存在すること。読み込み時の更新時刻とディスクが
// 違えば（外で編集された）上書きせず conflict を返す。一時ファイルに書いて rename。ノートは作らない。

import { existsSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from "fs";
import { isEditableMd, sameMtime } from "../shared/mdedit";

export type RawMd = { ok: boolean; text: string; mtime: number; error?: string };
export type SaveRes = { ok: boolean; mtime?: number; conflict?: boolean; error?: string };

/** 編集できるか確かめ、実体のパス（realpath）を返す。だめなら理由 */
function check(vaultRoot: string, path: string): { real: string } | { error: string } {
	if (!isEditableMd(vaultRoot, path)) return { error: "vault 内の .md だけ編集できる" };
	if (!existsSync(path)) return { error: "ファイルが無い（作成はしない）" };
	try {
		const real = realpathSync(path);
		if (!isEditableMd(realpathSync(vaultRoot), real)) return { error: "vault の外を指すリンクは編集できない" };
		return { real };
	} catch (e) {
		return { error: String(e) };
	}
}

export function readMdRaw(vaultRoot: string, path: string): RawMd {
	const c = check(vaultRoot, path);
	if ("error" in c) return { ok: false, text: "", mtime: 0, error: c.error };
	try {
		return { ok: true, text: readFileSync(c.real, "utf-8"), mtime: statSync(c.real).mtimeMs };
	} catch (e) {
		return { ok: false, text: "", mtime: 0, error: String(e) };
	}
}

export function saveMd(vaultRoot: string, path: string, text: string, loadedMtime: number): SaveRes {
	const c = check(vaultRoot, path);
	if ("error" in c) return { ok: false, error: c.error };
	try {
		if (!sameMtime(loadedMtime, statSync(c.real).mtimeMs)) return { ok: false, conflict: true, error: "ディスクのファイルが読み込み後に変わっている（上書きしない）" };
		const tmp = `${c.real}.manager-tmp`;
		writeFileSync(tmp, text);
		renameSync(tmp, c.real);
		return { ok: true, mtime: statSync(c.real).mtimeMs };
	} catch (e) {
		return { ok: false, error: `書けなかった: ${String(e)}` };
	}
}
