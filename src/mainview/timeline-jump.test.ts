import { describe, expect, test } from "bun:test";
import { activityJump, eventJump, jumpLabel, workerJump } from "./timeline-jump";

const has = (n: string) => n === "T";
const base = { task: "", summary: "", app: "Slack" };

describe("activityJump の優先順位", () => {
	test("1. 存在するタスクノートが最優先（URL があっても）", () => {
		expect(activityJump({ ...base, task: "T", summary: "https://x.test を見た" }, "2026-11-27", has)).toEqual({ type: "doc", target: "tasks/T.md" });
	});
	test("タスク名があってもノートが無ければ次へ（URL）", () => {
		expect(activityJump({ ...base, task: "無い", summary: "資料 https://x.test/a?b=1 を確認" }, "2026-11-27", has)).toEqual({ type: "url", target: "https://x.test/a?b=1" });
	});
	test("2. URL → 3. ファイルパス", () => {
		expect(activityJump({ ...base, summary: "~/Documents/a.md を編集" }, "2026-11-27", has)).toEqual({ type: "file", target: "~/Documents/a.md" });
		expect(activityJump({ ...base, summary: "/Users/x/y.ts を直した。" }, "2026-11-27", has)).toEqual({ type: "file", target: "/Users/x/y.ts" });
	});
	test("4. どれも無ければ記録元の日別ファイル（過去日も同じ）", () => {
		expect(activityJump(base, "2026-11-20", has)).toEqual({ type: "log", target: "state/activity/2026-11-20.jsonl" });
	});
});

describe("workerJump / eventJump", () => {
	test("worker は呼んだタブが開いていればそこ。無ければ理由つき none", () => {
		expect(workerJump("t1", (id) => id === "t1")).toEqual({ type: "term", target: "t1" });
		expect(workerJump("t2", () => false).type).toBe("none");
		expect(workerJump("", () => true).type).toBe("none");
	});
	test("予定: Meet > リンク > upcoming.md > ブリーフ > none", () => {
		const ev = { meet: "https://meet.test/x", links: [{ url: "https://doc.test" }] };
		expect(eventJump(ev, true, true, "memory/briefs/d.md")).toEqual({ type: "url", target: "https://meet.test/x" });
		expect(eventJump({ meet: "", links: ev.links }, true, true, "b")).toEqual({ type: "url", target: "https://doc.test" });
		expect(eventJump({ meet: "", links: [] }, true, true, "b")).toEqual({ type: "doc", target: "calendar/upcoming.md" });
		expect(eventJump({ meet: "", links: [] }, false, true, "memory/briefs/d.md")).toEqual({ type: "doc", target: "memory/briefs/d.md" });
		expect(eventJump({ meet: "", links: [] }, false, false, "b").type).toBe("none");
	});
});

describe("jumpLabel", () => {
	test("none は「元データなし」と理由、それ以外は開く先", () => {
		expect(jumpLabel({ type: "none", reason: "理由" })).toBe("元データなし（理由）");
		expect(jumpLabel({ type: "doc", target: "tasks/T.md" })).toContain("tasks/T.md");
	});
});
