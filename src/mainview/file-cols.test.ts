import { expect, test } from "bun:test";
import { COL_DEFAULT, COL_MAX, COL_MIN, clampCol, parseCols, serializeCols } from "./file-cols";

test("幅は最小・最大に収める。数値でなければ既定", () => {
	expect(clampCol("mtime", 1)).toBe(COL_MIN.mtime);
	expect(clampCol("mtime", 99999)).toBe(COL_MAX.mtime);
	expect(clampCol("tree", 200.4)).toBe(200);
	expect(clampCol("size", Number.NaN)).toBe(COL_DEFAULT.size);
});
test("保存値の復元。空・壊れた値・一部だけ壊れた値は既定で補う", () => {
	expect(parseCols(null)).toEqual(COL_DEFAULT);
	expect(parseCols("")).toEqual(COL_DEFAULT);
	expect(parseCols("{")).toEqual(COL_DEFAULT);
	expect(parseCols("null")).toEqual(COL_DEFAULT);
	expect(parseCols('{"mtime":"x","kind":200,"size":1}')).toEqual({ ...COL_DEFAULT, kind: 200, size: COL_MIN.size });
	expect(parseCols(serializeCols({ mtime: 150, birth: 140, kind: 90, size: 60, tree: 250 }))).toEqual({ mtime: 150, birth: 140, kind: 90, size: 60, tree: 250 });
});
test("旧い保存値（作成日時の列がない）は壊れた値にせず、新列に既定幅を入れる", () => {
	expect(parseCols('{"mtime":150,"kind":90,"size":60,"tree":250}')).toEqual({ mtime: 150, birth: COL_DEFAULT.birth, kind: 90, size: 60, tree: 250 });
	expect(clampCol("birth", 1)).toBe(COL_MIN.birth);
	expect(clampCol("birth", 9999)).toBe(COL_MAX.birth);
});
