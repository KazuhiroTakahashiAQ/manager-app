// タイムブロックの `[[ノート#見出し|別名]]` の純関数。DOM・ファイルに触れない。

export type NoteLink = { note: string; heading: string; alias: string };

/** リンクの中身（[[ ]] の内側）を分ける。別名（| 以降）と見出し（最初の # 以降）。別名つきの行を壊さないよう alias を保つ */
export function parseLink(inner: string): NoteLink {
	const bar = inner.indexOf("|");
	const target = bar < 0 ? inner : inner.slice(0, bar);
	const alias = bar < 0 ? "" : inner.slice(bar + 1);
	const hash = target.indexOf("#");
	return { note: (hash < 0 ? target : target.slice(0, hash)).trim(), heading: hash < 0 ? "" : target.slice(hash + 1).trim(), alias };
}

/** 組み立て。見出しなしは `ノート`、ありは `ノート#見出し`。別名があれば `|別名` を付ける */
export function buildLink(l: { note: string; heading?: string; alias?: string }): string {
	const note = l.note.trim();
	const heading = (l.heading ?? "").trim();
	return `${note}${heading ? `#${heading}` : ""}${l.alias ? `|${l.alias}` : ""}`;
}

/** ノート名・見出しの検証。問題があれば理由 */
export function validateLink(l: { note: string; heading?: string }): string | null {
	const note = l.note.trim();
	if (!note) return "ノート名が空";
	if (/[\[\]|#^\n\r]/.test(note)) return "ノート名に [ ] | # ^ 改行は使えない";
	if (/[\[\]|\n\r]/.test(l.heading ?? "")) return "見出しに [ ] | 改行は使えない";
	return null;
}

/** ノート本文の見出し（# 〜 ######）。frontmatter とコードブロックの中は除く。同じ見出しは 1 つ。末尾の # は取る */
export function extractHeadings(md: string): string[] {
	const out: string[] = [];
	const seen = new Set<string>();
	let fence = false;
	const lines = md.split("\n");
	let i = 0;
	if (lines[0] === "---") {
		const close = lines.indexOf("---", 1);
		if (close > 0) i = close + 1;
	}
	for (; i < lines.length; i++) {
		const l = lines[i]!;
		if (/^\s*(```|~~~)/.test(l)) {
			fence = !fence;
			continue;
		}
		if (fence) continue;
		const m = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(l);
		const h = m?.[1]?.trim();
		if (h && !seen.has(h)) {
			seen.add(h);
			out.push(h);
		}
	}
	return out;
}

/** 候補の絞り込み。前方一致 → 部分一致の順（大文字小文字は区別しない）。空の入力は先頭から。重複は除く */
export function filterCandidates(cands: readonly string[], query: string, limit = 8): string[] {
	const q = query.trim().toLowerCase();
	const uniq = [...new Set(cands.filter(Boolean))];
	if (!q) return uniq.slice(0, limit);
	const pre = uniq.filter((c) => c.toLowerCase().startsWith(q));
	const mid = uniq.filter((c) => !c.toLowerCase().startsWith(q) && c.toLowerCase().includes(q));
	return [...pre, ...mid].slice(0, limit);
}

/** ノート候補: 今日の Goal のノート → 直近に使ったノートの順（重複なし） */
export function noteCandidates(goalNotes: readonly string[], recent: readonly string[], max = 30): string[] {
	return [...new Set([...goalNotes, ...recent].filter(Boolean))].slice(0, max);
}

/** 直近に使ったノートの更新（先頭へ。重複は 1 つ。最大 n 件） */
export function pushRecent(recent: readonly string[], note: string, n = 10): string[] {
	const t = note.trim();
	return t ? [t, ...recent.filter((x) => x !== t)].slice(0, n) : [...recent];
}

/** ノート名 → 色相（0〜359）。同じ名前は常に同じ色（FNV-1a）。呼び出し側で oklch(L C 色相) にする */
export function noteHue(note: string): number {
	let h = 0x811c9dc5;
	for (let i = 0; i < note.length; i++) {
		h ^= note.charCodeAt(i);
		h = Math.imul(h, 0x01000193) >>> 0;
	}
	return (h >>> 0) % 360;
}

/** Obsidian の規則でノートを探す。name は | と # 以降を除いたもの。index は vault 相対パスの一覧。
 * 名前の一致は「ファイル名（拡張子なし）」か、パス末尾（a/b 形式）。完全一致を先に、なければ大文字小文字を無視。
 * 同名が複数なら nearDir（DailyNote のディレクトリ）に近い方 */
export function resolveNote(index: readonly string[], name: string, nearDir: string): string | null {
	const n = name.split("|")[0]!.split("#")[0]!.trim().replace(/\.md$/i, "");
	if (!n) return null;
	const pick = (eq: (a: string, b: string) => boolean) => {
		const hit = index.filter((p) => {
			const noExt = p.replace(/\.md$/i, "");
			return eq(noExt, n) || eq(noExt.slice(noExt.lastIndexOf("/") + 1), n) || (n.includes("/") && noExt.toLowerCase().endsWith(`/${n.toLowerCase()}`));
		});
		return hit.sort((a, b) => dist(a, nearDir) - dist(b, nearDir) || a.length - b.length || a.localeCompare(b))[0] ?? null;
	};
	return pick((a, b) => a === b) ?? pick((a, b) => a.toLowerCase() === b.toLowerCase());
}

/** ディレクトリの近さ（共通の先頭ディレクトリの数が多いほど近い）。小さいほど近い */
function dist(path: string, nearDir: string): number {
	const a = path.split("/").slice(0, -1);
	const b = nearDir.split("/").filter(Boolean);
	let k = 0;
	while (k < a.length && k < b.length && a[k] === b[k]) k++;
	return a.length + b.length - 2 * k;
}

/** 見出しの突き合わせ用の正規化（前後の空白・末尾の # を除き、小文字にする） */
export const normHeading = (h: string): string => h.replace(/\s*#+\s*$/, "").trim().toLowerCase();
/** 見出し一覧の中から、リンクの見出しに合う位置（0 始まり）。無ければ -1 */
export const headingIndex = (headings: readonly string[], want: string): number => {
	const w = normHeading(want);
	return w ? headings.findIndex((h) => normHeading(h) === w) : -1;
};

/**
 * ノート本文の末尾に `## 見出し` を足した本文。すでに同じ見出し（レベル不問・大文字小文字と前後の空白は同一とみなす）があれば null。
 * 既存の本文は変えない。末尾に改行が無ければ補い、空行を 1 つ空けて追記する。
 */
export function withHeadingAppended(md: string, heading: string): string | null {
	const h = heading.trim();
	if (!h || headingIndex(extractHeadings(md), h) >= 0) return null;
	const body = md === "" ? "" : md.endsWith("\n") ? md : `${md}\n`;
	const sep = body === "" || body.endsWith("\n\n") ? "" : "\n";
	return `${body}${sep}## ${h}\n`;
}
