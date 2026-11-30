// カレンダー提案（点線のタイムブロック）の非表示。日付 × 提案（開始・終了・ノート名）単位で覚える。DOM に触れない純関数。
// 予定にイベント ID が無いので、開始・終了・ノート名（yymmdd 付き）の組をキーにする。DailyNote には何も書かない。

export type Sug = { start: string; end: string; title: string };
export type SuggestPrefs = { show: boolean; hidden: Record<string, string[]> };

export const defaultPrefs = (): SuggestPrefs => ({ show: true, hidden: {} });
export const hideKey = (s: Sug): string => `${s.start}|${s.end}|${s.title}`;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const addDays = (d: string, n: number): string => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** 保存値 → 設定。壊れた値は既定。日付・文字列以外は捨てる */
export function parsePrefs(raw: string | null | undefined): SuggestPrefs {
	try {
		const v = raw ? (JSON.parse(raw) as { show?: unknown; hidden?: unknown }) : null;
		if (!v || typeof v !== "object" || Array.isArray(v) || typeof v.show !== "boolean") return defaultPrefs();
		const hidden: Record<string, string[]> = {};
		if (v.hidden && typeof v.hidden === "object" && !Array.isArray(v.hidden))
			for (const [d, ks] of Object.entries(v.hidden as Record<string, unknown>)) if (DATE_RE.test(d) && Array.isArray(ks)) hidden[d] = [...new Set(ks.filter((k): k is string => typeof k === "string"))];
		return { show: v.show, hidden };
	} catch {
		return defaultPrefs();
	}
}
export const serializePrefs = (p: SuggestPrefs): string => JSON.stringify(p);

export const isHidden = (p: SuggestPrefs, date: string, s: Sug): boolean => (p.hidden[date] ?? []).includes(hideKey(s));

/** その提案を非表示にする（元は変えない） */
export function hide(p: SuggestPrefs, date: string, s: Sug): SuggestPrefs {
	return isHidden(p, date, s) ? p : { ...p, hidden: { ...p.hidden, [date]: [...(p.hidden[date] ?? []), hideKey(s)] } };
}
/** その日の非表示をすべて戻す */
export function restore(p: SuggestPrefs, date: string): SuggestPrefs {
	if (!p.hidden[date]) return p;
	const { [date]: _d, ...rest } = p.hidden;
	return { ...p, hidden: rest };
}
/** today の 14 日より前の記録を捨てる */
export function prune(p: SuggestPrefs, today: string, days = 14): SuggestPrefs {
	const min = addDays(today, -days);
	const hidden = Object.fromEntries(Object.entries(p.hidden).filter(([d]) => d >= min));
	return Object.keys(hidden).length === Object.keys(p.hidden).length ? p : { ...p, hidden };
}

/** 表示する提案と、非表示にしている件数（戻すボタン用）。show=false なら全部出さない（件数は数える） */
export function visibleSuggestions(all: readonly Sug[], p: SuggestPrefs, date: string): { shown: Sug[]; hiddenCount: number } {
	const hiddenCount = all.filter((s) => isHidden(p, date, s)).length;
	return { shown: p.show ? all.filter((s) => !isHidden(p, date, s)) : [], hiddenCount };
}
