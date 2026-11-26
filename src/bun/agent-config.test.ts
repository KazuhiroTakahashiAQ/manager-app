import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { applyAgentSettings, saveAgentSettings, setFrontmatterKey, validEffort, validFile, validModel } from "./agent-config";

const doc = "---\nname: builder\ndescription: 作る # コメント\nmodel: sonnet\n---\n\n本文 model: x\n";

describe("setFrontmatterKey", () => {
	test("既存の行を置き換え、他は不変", () => {
		expect(setFrontmatterKey(doc, "model", "opus")).toBe(doc.replace("model: sonnet", "model: opus"));
	});
	test("同じ値なら文字列そのまま", () => {
		expect(setFrontmatterKey(doc, "model", "sonnet")).toBe(doc);
	});
	test("無ければ after の直後に足す。after が無ければ frontmatter の末尾", () => {
		expect(setFrontmatterKey(doc, "effort", "high", "model")).toBe(doc.replace("model: sonnet\n", "model: sonnet\neffort: high\n"));
		expect(setFrontmatterKey(doc, "effort", "high")).toBe(doc.replace("model: sonnet\n---", "model: sonnet\neffort: high\n---"));
	});
	test("null で行を消す。無い行の削除は何もしない", () => {
		const d = doc.replace("model: sonnet\n", "model: sonnet\neffort: low\n");
		expect(setFrontmatterKey(d, "effort", null)).toBe(doc);
		expect(setFrontmatterKey(doc, "effort", null)).toBe(doc);
	});
	test("本文の model: は触らない", () => {
		expect(setFrontmatterKey(doc, "model", "haiku")!.endsWith("本文 model: x\n")).toBe(true);
	});
	test("CRLF を保つ（足す行も CRLF）", () => {
		const crlf = doc.replace(/\n/g, "\r\n");
		const out = setFrontmatterKey(setFrontmatterKey(crlf, "model", "opus")!, "effort", "max", "model")!;
		expect(out).toBe(crlf.replace("model: sonnet\r\n", "model: opus\r\neffort: max\r\n"));
		expect(out.includes("\n") && out.split("\n").every((l, i, a) => i === a.length - 1 || l.endsWith("\r"))).toBe(true);
	});
	test("末尾改行なしでも壊さない", () => {
		const d = "---\nmodel: sonnet\n---";
		expect(setFrontmatterKey(d, "effort", "low", "model")).toBe("---\nmodel: sonnet\neffort: low\n---");
		expect(setFrontmatterKey("---\nname: a\n---", "model", "opus")).toBe("---\nname: a\nmodel: opus\n---");
	});
	test("frontmatter が無ければ null", () => {
		expect(setFrontmatterKey("本文だけ\n", "model", "opus")).toBeNull();
		expect(setFrontmatterKey("---\nname: a\n", "model", "opus")).toBeNull();
	});
});

describe("applyAgentSettings", () => {
	test("model と effort をそろえる。effort 空で行を消す", () => {
		const a = applyAgentSettings(doc, "opus", "xhigh")!;
		expect(a).toContain("model: opus\neffort: xhigh\n");
		expect(applyAgentSettings(a, "opus", "")).toBe(doc.replace("sonnet", "opus"));
	});
});

describe("検証", () => {
	test("ファイル名", () => {
		expect(validFile("builder.md")).toBe(true);
		for (const n of ["../x.md", "a/b.md", "x.txt", ".x.md", "", "a b.md"]) expect(validFile(n)).toBe(false);
	});
	test("model と effort", () => {
		expect(validModel("opus")).toBe(true);
		expect(validModel("claude-sonnet-4-5")).toBe(true);
		expect(validModel("a b")).toBe(false);
		expect(validModel("")).toBe(false);
		expect(validEffort("")).toBe(true);
		expect(validEffort("xhigh")).toBe(true);
		expect(validEffort("ultra")).toBe(false);
	});
});

const dirs: string[] = [];
afterEach(() => {
	while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});
function mk() {
	const root = mkdtempSync(join(tmpdir(), "agent-"));
	dirs.push(root);
	mkdirSync(join(root, ".claude", "agents"), { recursive: true });
	const p = join(root, ".claude", "agents", "builder.md");
	writeFileSync(p, doc);
	return { root, p, mtime: statSync(p).mtimeMs };
}

describe("saveAgentSettings", () => {
	test("書き換えて mtime を返す。tmp は残らない", () => {
		const { root, p, mtime } = mk();
		const r = saveAgentSettings(root, { file: "builder.md", model: "opus", effort: "high", mtime });
		expect(r.ok).toBe(true);
		expect(readFileSync(p, "utf-8")).toBe(doc.replace("model: sonnet\n", "model: opus\neffort: high\n"));
		expect(readdirSync(join(root, ".claude", "agents"))).toEqual(["builder.md"]);
		expect(r.mtime).toBe(statSync(p).mtimeMs);
	});
	test("競合（読んだあとに別で更新）は書かない", () => {
		const { root, p, mtime } = mk();
		utimesSync(p, new Date(), new Date(Date.now() + 5000));
		const r = saveAgentSettings(root, { file: "builder.md", model: "opus", effort: "", mtime });
		expect(r.ok).toBe(false);
		expect(readFileSync(p, "utf-8")).toBe(doc);
	});
	test("不正な入力は書かない", () => {
		const { root, p, mtime } = mk();
		for (const req of [
			{ file: "../builder.md", model: "opus", effort: "" },
			{ file: "builder.md", model: "o p", effort: "" },
			{ file: "builder.md", model: "opus", effort: "ultra" },
			{ file: "nope.md", model: "opus", effort: "" },
		])
			expect(saveAgentSettings(root, { ...req, mtime }).ok).toBe(false);
		expect(readFileSync(p, "utf-8")).toBe(doc);
	});
	test("変更なしは ok のまま書かない", () => {
		const { root, mtime } = mk();
		expect(saveAgentSettings(root, { file: "builder.md", model: "sonnet", effort: "", mtime }).ok).toBe(true);
	});
});
