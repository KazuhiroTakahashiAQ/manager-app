import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { readApprovals, revokeApproval } from "./approvals";

let cwd = "";
const e = (id: string) => ({ id, service: "sheets", approvedAt: "2026-12-01T00:00:00.000Z", expiresAt: "2026-12-08T00:00:00.000Z", tool: "gws_update_spreadsheet_values", target: "S1 A1" });
beforeEach(() => {
	cwd = mkdtempSync(join(tmpdir(), "appr-"));
	mkdirSync(join(cwd, "state", "approvals"), { recursive: true });
});
afterEach(() => rmSync(cwd, { recursive: true, force: true }));

test("台帳が無い・壊れている・形が違うときは空", () => {
	expect(readApprovals(cwd)).toEqual([]);
	writeFileSync(join(cwd, "state", "approvals", "ledger.json"), "{壊れ");
	expect(readApprovals(cwd)).toEqual([]);
	writeFileSync(join(cwd, "state", "approvals", "ledger.json"), JSON.stringify({ entries: [{ id: 1 }, e("a")] }));
	expect(readApprovals(cwd).map((x) => x.id)).toEqual(["a"]);
});
test("1 件だけ取り消す。無い id・台帳なしは false で何も変えない", () => {
	const p = join(cwd, "state", "approvals", "ledger.json");
	writeFileSync(p, JSON.stringify({ entries: [e("a"), e("b")] }));
	expect(revokeApproval(cwd, "zzz")).toBe(false);
	expect(revokeApproval(cwd, "a")).toBe(true);
	expect(JSON.parse(readFileSync(p, "utf-8")).entries.map((x: { id: string }) => x.id)).toEqual(["b"]);
	rmSync(p);
	expect(revokeApproval(cwd, "b")).toBe(false);
});
