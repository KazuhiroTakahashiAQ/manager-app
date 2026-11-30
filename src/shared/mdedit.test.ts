import { describe, expect, test } from "bun:test";
import { insideDir, isEditableMd, sameMtime } from "./mdedit";

const V = "/Users/x/Vault";
describe("編集できる md", () => {
	test("vault 内の絶対パスの .md だけ。root 自身・外・相対・.. を含むものは不可", () => {
		expect(isEditableMd(V, `${V}/Manager/a.md`)).toBe(true);
		expect(isEditableMd(V, `${V}/DailyNote/日本語.MD`)).toBe(true);
		expect(isEditableMd(V, "/Users/x/Documents/work/a.md")).toBe(false);
		expect(isEditableMd(V, `${V}-other/a.md`)).toBe(false);
		expect(isEditableMd(V, `${V}/a.txt`)).toBe(false);
		expect(isEditableMd(V, "Manager/a.md")).toBe(false);
		expect(isEditableMd(V, `${V}/../a.md`)).toBe(false);
		expect(insideDir(V, V)).toBe(false);
		expect(insideDir(`${V}/`, `${V}/a.md`)).toBe(true);
	});
	test("更新時刻の比較（1ms 未満の差は同じ）", () => {
		expect(sameMtime(1000.2, 1000.6)).toBe(true);
		expect(sameMtime(1000, 1002)).toBe(false);
	});
});
