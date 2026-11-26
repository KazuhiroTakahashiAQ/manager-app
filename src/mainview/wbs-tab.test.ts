import { describe, expect, test } from "bun:test";
import { INDENT_MAX_DEPTH, INDENT_STEP, indentPx, termForTask } from "./wbs-tab";

describe("indentPx", () => {
	test("深さ 1 段ごとに 24px", () => {
		expect(indentPx(0)).toBe(0);
		expect(indentPx(1)).toBe(INDENT_STEP);
		expect(indentPx(2)).toBe(INDENT_STEP * 2);
	});
	test("上限と不正値", () => {
		expect(indentPx(99)).toBe(INDENT_MAX_DEPTH * INDENT_STEP);
		expect(indentPx(-1)).toBe(0);
		expect(indentPx(NaN)).toBe(0);
		expect(indentPx(1.9)).toBe(INDENT_STEP);
	});
});

describe("termForTask", () => {
	const terms = [
		{ id: "main", kind: "main" },
		{ id: "a", kind: "task", taskPath: "tasks/a.md" },
		{ id: "b", kind: "task", taskPath: "tasks/b.md" },
		{ id: "a2", kind: "task", taskPath: "tasks/a.md" },
	];
	test("パスで引く。複数なら先に開いたもの", () => {
		expect(termForTask(terms, "tasks/a.md")?.id).toBe("a");
		expect(termForTask(terms, "tasks/b.md")?.id).toBe("b");
	});
	test("なければ undefined", () => {
		expect(termForTask(terms, "tasks/zzz.md")).toBeUndefined();
		expect(termForTask(terms, "")).toBeUndefined();
	});
});
