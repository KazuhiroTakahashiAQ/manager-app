import { expect, test } from "bun:test";
import { nextMode } from "./mode-cycle";

test("GUI を持たないタブ: Claude → Shell → File → Claude（従来どおり）", () => {
	expect(nextMode("claude")).toBe("shell");
	expect(nextMode("shell")).toBe("file");
	expect(nextMode("file")).toBe("claude");
});
test("mgr のタブ: GUI → Claude → Shell → File → GUI", () => {
	expect(nextMode("gui", true)).toBe("claude");
	expect(nextMode("claude", true)).toBe("shell");
	expect(nextMode("shell", true)).toBe("file");
	expect(nextMode("file", true)).toBe("gui");
});
test("GUI を持たないタブが gui だったとき（保存値の食い違い）は Claude へ", () => {
	expect(nextMode("gui")).toBe("claude");
});
