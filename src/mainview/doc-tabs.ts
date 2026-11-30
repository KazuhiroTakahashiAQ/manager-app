// ノートのタブの表示名と、固定タブ（シート）を除いた並び。

import { SHEET_LABEL, SHEET_TAB } from "./sheet-tab";

/** 廃止した「今」タブのパス。リロード控えに残っていても開かない */
const LEGACY_TABS = ["app:now", "app:readme"];

/** ノートのタブの表示名 */
export function docLabel(path: string): string {
	if (path === SHEET_TAB) return SHEET_LABEL;
	return path.split("/").pop()!.replace(/\.md$/, "");
}

/** 並びの後ろに出す「開いたノート」のタブ。シートは固定タブで別に出すので除く */
export function dynamicDocTabs<T extends { path: string }>(tabs: readonly T[]): T[] {
	return tabs.filter((t) => t.path !== SHEET_TAB && !LEGACY_TABS.includes(t.path));
}

/** ダッシュボードへドラッグして md カードにできるタブか（ノートのタブ。シート・思いつき・関係者などの特別なタブは除く） */
export const isMdTabPath = (path: string): boolean => !path.startsWith("app:") && /\.md$/i.test(path) && path !== SHEET_TAB;

/**
 * ノートのタブのパス（Manager/ からの相対。"../DailyNote/x.md" の形もある。絶対パスはそのまま）→ 絶対パス。
 * `.` と `..` を畳む。vault の外へ出る相対パスでも、そのまま絶対パスにするだけ（読めるかは読む側が判断する）。
 */
export function absDocPath(managerDir: string, path: string): string {
	const parts = (path.startsWith("/") ? path : `${managerDir}/${path}`).split("/");
	const out: string[] = [];
	for (const p of parts) {
		if (p === "" || p === ".") continue;
		if (p === "..") out.pop();
		else out.push(p);
	}
	return `/${out.join("/")}`;
}
