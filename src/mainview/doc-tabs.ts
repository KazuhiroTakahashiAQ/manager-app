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
