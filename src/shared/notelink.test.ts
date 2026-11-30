import { describe, expect, test } from "bun:test";
import { buildLink, extractHeadings, filterCandidates, noteCandidates, noteHue, parseLink, pushRecent, resolveNote, validateLink } from "./notelink";

describe("parseLink / buildLink", () => {
	test("ノートだけ・ノート#見出し・別名つきを分ける。往復で元に戻る", () => {
		expect(parseLink("会議")).toEqual({ note: "会議", heading: "", alias: "" });
		expect(parseLink("会議#議題 1")).toEqual({ note: "会議", heading: "議題 1", alias: "" });
		expect(parseLink("会議#議題|表示名")).toEqual({ note: "会議", heading: "議題", alias: "表示名" });
		expect(parseLink("会議|表示名")).toEqual({ note: "会議", heading: "", alias: "表示名" });
		for (const s of ["会議", "会議#議題", "会議#議題|別名", "会議|別名", "a#b#c"]) expect(buildLink(parseLink(s))).toBe(s);
	});
	test("見出しを編集しても別名は保つ。見出しを空にすると # が消える", () => {
		const l = parseLink("会議#旧|別名");
		expect(buildLink({ ...l, heading: "新" })).toBe("会議#新|別名");
		expect(buildLink({ ...l, heading: "" })).toBe("会議|別名");
	});
	test("検証: ノート名は必須で | # [ ] ^ 不可。見出しは [ ] | 不可", () => {
		expect(validateLink({ note: "a", heading: "b" })).toBeNull();
		expect(validateLink({ note: " " })).toContain("空");
		expect(validateLink({ note: "a#b" })).not.toBeNull();
		expect(validateLink({ note: "a", heading: "x|y" })).not.toBeNull();
	});
});

describe("extractHeadings", () => {
	test("見出しを順に。frontmatter・コードブロックの # は除く。末尾の # と重複は整理", () => {
		const md = "---\ntitle: x\n# not\n---\n# A\ntext\n## B ##\n```\n# code\n```\n### A\n#tag\n";
		expect(extractHeadings(md)).toEqual(["A", "B"]);
		expect(extractHeadings("")).toEqual([]);
	});
});

describe("候補", () => {
	test("前方一致が先、次に部分一致。大文字小文字は区別しない。上限・重複", () => {
		expect(filterCandidates(["Beta", "alpha", "xalpha", "alp"], "ALP")).toEqual(["alpha", "alp", "xalpha"]);
		expect(filterCandidates(["a", "a", "b"], "")).toEqual(["a", "b"]);
		expect(filterCandidates(["a1", "a2", "a3"], "a", 2)).toEqual(["a1", "a2"]);
		expect(filterCandidates(["x"], "zzz")).toEqual([]);
	});
	test("ノート候補は Goal 優先・直近が続く。直近は先頭へ・最大件数", () => {
		expect(noteCandidates(["g1", "g2"], ["r1", "g1"])).toEqual(["g1", "g2", "r1"]);
		expect(pushRecent(["a", "b", "c"], "b")).toEqual(["b", "a", "c"]);
		expect(pushRecent(["a"], "  ")).toEqual(["a"]);
		expect(pushRecent(["a", "b"], "c", 2)).toEqual(["c", "a"]);
	});
});

describe("noteHue", () => {
	test("同じ名前は常に同じ色相で 0〜359。違う名前は（ほぼ）違う", () => {
		expect(noteHue("会議")).toBe(noteHue("会議"));
		for (const n of ["", "a", "会議", "261130 定例"]) expect(noteHue(n)).toBeGreaterThanOrEqual(0), expect(noteHue(n)).toBeLessThan(360);
		expect(new Set(["a", "b", "c", "d", "e", "f"].map(noteHue)).size).toBeGreaterThan(4);
	});
});

describe("resolveNote（Obsidian の規則）", () => {
	const idx = ["Projects/会議.md", "DailyNote/会議.md", "Other/deep/会議.md", "a/Memo.md", "b/memo.md", "x.md"];
	test("| と # 以降を除いた名前で探す", () => expect(resolveNote(idx, "x#見出し|別名", "DailyNote")).toBe("x.md"));
	test("同名が複数なら DailyNote に近い方", () => {
		expect(resolveNote(idx, "会議", "DailyNote")).toBe("DailyNote/会議.md");
		expect(resolveNote(idx, "会議", "Projects/sub")).toBe("Projects/会議.md");
	});
	test("完全一致を先に、なければ大文字小文字を無視。パス付きの名前も。見つからなければ null", () => {
		expect(resolveNote(idx, "Memo", "")).toBe("a/Memo.md");
		expect(resolveNote(idx, "MEMO", "")).toBe("a/Memo.md");
		expect(resolveNote(idx, "deep/会議", "")).toBe("Other/deep/会議.md");
		expect(resolveNote(idx, "無い", "")).toBeNull();
		expect(resolveNote(idx, "#だけ", "")).toBeNull();
	});
});

import { headingIndex, normHeading } from "./notelink";

describe("見出しの突き合わせ（alt+クリックのジャンプ用）", () => {
	test("大文字小文字・前後の空白・末尾の # を無視して一致を探す", () => {
		expect(normHeading("  Agenda ## ")).toBe("agenda");
		expect(headingIndex(["概要", "Agenda", "決定"], "agenda ")).toBe(1);
		expect(headingIndex(["概要"], "無い")).toBe(-1);
		expect(headingIndex(["概要"], "")).toBe(-1);
	});
});

import { withHeadingAppended } from "./notelink";

describe("withHeadingAppended", () => {
	test("末尾に空行 + ## 見出し。既存の本文は変えない（日本語の見出し）", () => {
		expect(withHeadingAppended("# 概要\n本文\n", "雑感")).toBe("# 概要\n本文\n\n## 雑感\n");
	});
	test("末尾に改行が無ければ補う。空のノートは見出しだけ。末尾がすでに空行なら増やさない", () => {
		expect(withHeadingAppended("本文", "雑感")).toBe("本文\n\n## 雑感\n");
		expect(withHeadingAppended("", "雑感")).toBe("## 雑感\n");
		expect(withHeadingAppended("本文\n\n", "雑感")).toBe("本文\n\n## 雑感\n");
	});
	test("同じ見出しがあれば何もしない（レベル・大文字小文字・前後の空白の差は同一、同名の重複でも 1 つあれば既存）", () => {
		expect(withHeadingAppended("### Agenda\n", "agenda ")).toBeNull();
		expect(withHeadingAppended("# 雑感 #\n## 雑感\n", "  雑感")).toBeNull();
		expect(withHeadingAppended("x\n", "")).toBeNull();
	});
});
