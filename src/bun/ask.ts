// 人への構造化した問い（state/ui/ask-*.json）の読み書き。回答は handoff ファイルに書き、既存の配達（hub.pickHandoffs）がそのセッションに貼る。
// 期限切れ・日付またぎの open の問いは messages/（kind=確認）に移す。答え済みの記録は 3 日で消す。

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "fs";
import { join } from "path";
import { answerHandoff, type Ask, askTermId, askToMessage, isStale, localStamp, parseAsk } from "../shared/ask";

const dirOf = (cwd: string) => join(cwd, "state", "ui");
const KEEP_MS = 3 * 86_400_000;

function writeJson(path: string, v: unknown) {
	const tmp = `${path}.tmp`;
	writeFileSync(tmp, JSON.stringify(v, null, 2));
	renameSync(tmp, path);
}

/** ask の一覧（作成の古い順）。読めないファイルは飛ばす（書きかけ） */
export function listAsks(cwd: string, now = new Date()): Ask[] {
	const dir = dirOf(cwd);
	if (!existsSync(dir)) return [];
	const out: Ask[] = [];
	for (const f of readdirSync(dir).filter((x) => /^ask-.*\.json$/.test(x))) {
		try {
			const a = parseAsk(JSON.parse(readFileSync(join(dir, f), "utf-8")), f, now);
			if (a) out.push(a);
		} catch {
			// 書きかけ
		}
	}
	return out.sort((x, y) => x.created.localeCompare(y.created) || x.id.localeCompare(y.id));
}

const rawOf = (cwd: string, id: string): Record<string, unknown> | null => {
	try {
		return JSON.parse(readFileSync(join(dirOf(cwd), `ask-${id}.json`), "utf-8"));
	} catch {
		return null;
	}
};

export type AnswerRes = { ok: boolean; error?: string };

/** 回答する: handoff を書いて（配達は既存の経路）、ask を answered にする */
export function answerAsk(cwd: string, id: string, answer: string, now = new Date()): AnswerRes {
	const text = answer.trim();
	if (!text) return { ok: false, error: "回答が空" };
	const raw = rawOf(cwd, id);
	const ask = raw ? parseAsk(raw, `ask-${id}.json`, now) : null;
	if (!raw || !ask) return { ok: false, error: "その問いが見つからない" };
	if (ask.status !== "open") return { ok: false, error: "すでに回答済み・移動済み" };
	if (!askTermId(ask.from)) return { ok: false, error: `回答の宛先（from）が読めない: ${ask.from || "（空）"}` };
	const dir = dirOf(cwd);
	mkdirSync(dir, { recursive: true });
	// 同じ秒の handoff と名前が重ならないようにする
	let name = `handoff-${localStamp(now)}-ask.json`;
	for (let i = 2; existsSync(join(dir, name)); i++) name = `handoff-${localStamp(now)}-ask${i}.json`;
	writeJson(join(dir, name), answerHandoff(ask, text));
	writeJson(join(dir, `ask-${id}.json`), { ...raw, status: "answered", answer: text, answered_at: now.toISOString() });
	return { ok: true };
}

/** 期限切れ・日付またぎの open を messages に移し、古い記録を消す。変えたら true */
export function sweepAsks(cwd: string, now = new Date()): boolean {
	let changed = false;
	for (const a of listAsks(cwd, now)) {
		const path = join(dirOf(cwd), `ask-${a.id}.json`);
		if (isStale(a, now)) {
			const m = askToMessage(a, now);
			const mdir = join(cwd, "messages");
			mkdirSync(mdir, { recursive: true });
			let name = m.name;
			for (let i = 2; existsSync(join(mdir, name)); i++) name = m.name.replace(/\.md$/, `-${i}.md`);
			writeFileSync(join(mdir, name), m.content);
			const raw = rawOf(cwd, a.id) ?? {};
			writeJson(path, { ...raw, status: "moved", moved_to: `messages/${name}` });
			changed = true;
		} else if (a.status !== "open") {
			try {
				if (now.getTime() - statSync(path).mtimeMs > KEEP_MS) {
					rmSync(path, { force: true });
					changed = true;
				}
			} catch {
				// 消えていた
			}
		}
	}
	return changed;
}
