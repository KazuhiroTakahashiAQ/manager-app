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

import { colorTerms } from "./wbs-tab";

describe("colorTerms（親子の色の一致）", () => {
	const tabs: Record<string, string> = {};
	const f = (p: string) => tabs[p];
	const rows = [
		{ path: "p", depth: 0 },
		{ path: "c1", depth: 1 },
		{ path: "g1", depth: 2 },
		{ path: "c2", depth: 1 },
		{ path: "q", depth: 0 },
		{ path: "qc", depth: 1 },
	];
	const run = (t: Record<string, string>) => {
		for (const k of Object.keys(tabs)) delete tabs[k];
		Object.assign(tabs, t);
		return colorTerms(rows, f);
	};
	test("親にタブがあれば、独自タブのある子・孫も親の色（別スロットでもズレない）", () => {
		expect(run({ p: "A", c1: "B", g1: "C" })).toEqual(["A", "A", "A", "A", undefined, undefined]);
	});
	test("子にだけタブがあれば、親は無色、その子と子孫はそのタブの色。兄弟は無色", () => {
		expect(run({ c1: "B" })).toEqual([undefined, "B", "B", undefined, undefined, undefined]);
		expect(run({ g1: "C" })).toEqual([undefined, undefined, "C", undefined, undefined, undefined]);
	});
	test("別のルートは別の色。前のルートの色は引き継がない", () => {
		expect(run({ p: "A", q: "Q" })).toEqual(["A", "A", "A", "A", "Q", "Q"]);
	});
	test("タブが無ければ全部無色。親子の色は常に一致", () => {
		expect(run({})).toEqual(rows.map(() => undefined));
		const out = run({ p: "A", c2: "X" });
		expect(out.slice(0, 4).every((x) => x === "A")).toBe(true);
	});
});
