import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { readMdRaw, saveMd } from "./mdsave";

let root = "";
let outside = "";
beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "mdsave-vault-"));
	outside = mkdtempSync(join(tmpdir(), "mdsave-out-"));
	mkdirSync(join(root, "Manager"));
	writeFileSync(join(root, "Manager", "a.md"), "---\ntitle: a\n---\n# 見出し\r\n本文\n");
	writeFileSync(join(outside, "o.md"), "外\n");
});
afterEach(() => {
	rmSync(root, { recursive: true, force: true });
	rmSync(outside, { recursive: true, force: true });
});

describe("saveMd", () => {
	test("読み込み → 保存。内容はそのまま（frontmatter・CRLF も）書かれ、一時ファイルは残らない", () => {
		const p = join(root, "Manager", "a.md");
		const r = readMdRaw(root, p);
		expect(r.ok).toBe(true);
		const next = r.text + "追記\n";
		const s = saveMd(root, p, next, r.mtime);
		expect(s.ok).toBe(true);
		expect(readFileSync(p, "utf-8")).toBe(next);
		expect(existsSync(`${p}.manager-tmp`)).toBe(false);
	});
	test("読み込み後にディスクが変わっていたら上書きせず conflict", () => {
		const p = join(root, "Manager", "a.md");
		const r = readMdRaw(root, p);
		writeFileSync(p, "外で編集された\n");
		utimesSync(p, new Date(), new Date(Date.now() + 5000));
		const s = saveMd(root, p, "自分の編集\n", r.mtime);
		expect(s).toMatchObject({ ok: false, conflict: true });
		expect(readFileSync(p, "utf-8")).toBe("外で編集された\n");
	});
	test("vault 外・.md 以外・存在しないファイル・相対パスは編集しない（作成もしない）", () => {
		expect(saveMd(root, join(outside, "o.md"), "x", 0).ok).toBe(false);
		expect(readFileSync(join(outside, "o.md"), "utf-8")).toBe("外\n");
		expect(saveMd(root, join(root, "Manager", "a.txt"), "x", 0).ok).toBe(false);
		expect(saveMd(root, join(root, "Manager", "new.md"), "x", 0).ok).toBe(false);
		expect(existsSync(join(root, "Manager", "new.md"))).toBe(false);
		expect(saveMd(root, "Manager/a.md", "x", 0).ok).toBe(false);
		expect(readMdRaw(root, join(outside, "o.md")).ok).toBe(false);
	});
	test("vault の外を指すシンボリックリンクは編集できない", () => {
		symlinkSync(join(outside, "o.md"), join(root, "Manager", "link.md"));
		expect(saveMd(root, join(root, "Manager", "link.md"), "x", 0).ok).toBe(false);
		expect(readFileSync(join(outside, "o.md"), "utf-8")).toBe("外\n");
	});
});
