import { expect, test } from "bun:test";
import { DOUBLE_MS, isDouble, rowAction } from "./file-click";

test("フォルダは単クリックで入る、ファイルは選択 → ダブルで開く", () => {
	expect(rowAction(true, false)).toBe("enter");
	expect(rowAction(true, true)).toBe("enter");
	expect(rowAction(false, false)).toBe("select");
	expect(rowAction(false, true)).toBe("open");
});
test("ダブルクリックは同じパスを時間内に 2 回", () => {
	expect(isDouble(null, "/a", 0)).toBe(false);
	expect(isDouble({ path: "/a", at: 0 }, "/a", DOUBLE_MS)).toBe(true);
	expect(isDouble({ path: "/a", at: 0 }, "/a", DOUBLE_MS + 1)).toBe(false);
	expect(isDouble({ path: "/a", at: 0 }, "/b", 10)).toBe(false); // 移動直後の別の行は開かない
});
