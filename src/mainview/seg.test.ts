import { describe, expect, test } from "bun:test";
import { runKindClass } from "./seg";

describe("seg", () => {
	test("runKindClass", () => {
		expect(runKindClass("task")).toBe("rk-task");
		expect(runKindClass("main")).toBe("rk-main");
		expect(runKindClass("x y")).toBe("");
	});
});
