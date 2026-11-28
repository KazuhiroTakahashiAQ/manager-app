// タイムラインの表示日の切り替え（前日 / 今日 / 翌日）。DOM に触れない純関数。日付は "YYYY-MM-DD"。

const DAY_MS = 86_400_000;
const isYmd = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

export function addDays(date: string, n: number): string {
	const t = Date.parse(`${date}T00:00:00Z`) + n * DAY_MS;
	return new Date(t).toISOString().slice(0, 10);
}

/** 見られる最も古い日。活動の記録の日付のうち最古、無ければ前日（予定は前日から保存される） */
export function earliestDay(today: string, activityDates: readonly string[]): string {
	const dates = activityDates.filter((d) => isYmd(d) && d <= today).sort();
	return dates[0] ?? addDays(today, -1);
}

/** 表示日を delta 日動かす。範囲（earliest〜today）の外には出ない。動けなければ現在の日付のまま */
export function shiftDay(view: string, delta: number, today: string, earliest: string): string {
	const next = addDays(view, delta);
	return next > today || next < earliest ? view : next;
}

export const canPrev = (view: string, earliest: string): boolean => view > earliest;
export const canNext = (view: string, today: string): boolean => view < today;

/** 表示日が今日か。過去日では現在時刻の線と、現在時刻まで伸びる表現を出さない */
export const isLiveDay = (view: string, today: string): boolean => view === today;

/** 予定が残っている範囲（calendar/upcoming.md は前日から）か */
export const hasPlanRange = (view: string, today: string): boolean => view >= addDays(today, -1);
