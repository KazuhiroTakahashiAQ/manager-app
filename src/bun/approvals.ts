// 外部書き込みの承認台帳（vault の state/approvals/ledger.json。書くのは vault 側の hook scripts/hooks/approvals.ts）。
// アプリは読んで GUI に出し、人が「取り消す」ときだけ 1 件を消す（scripts/approvals.ts の revoke と同じ）。

import { existsSync, readFileSync, renameSync, writeFileSync } from "fs";
import { join } from "path";

export type ApprovalEntry = { id: string; service: string; approvedAt: string; expiresAt: string; tool: string; target: string };

const pathOf = (cwd: string) => join(cwd, "state", "approvals", "ledger.json");

export function readApprovals(cwd: string): ApprovalEntry[] {
	try {
		const v = JSON.parse(readFileSync(pathOf(cwd), "utf-8")) as { entries?: unknown };
		if (!Array.isArray(v.entries)) return [];
		return v.entries.filter((e): e is ApprovalEntry => !!e && typeof e.id === "string" && typeof e.service === "string" && typeof e.approvedAt === "string" && typeof e.expiresAt === "string").map((e) => ({ id: e.id, service: e.service, approvedAt: e.approvedAt, expiresAt: e.expiresAt, tool: String(e.tool ?? ""), target: String(e.target ?? "") }));
	} catch {
		return [];
	}
}

/** 1 件を取り消す。台帳が無い・その id が無ければ false（何も書かない） */
export function revokeApproval(cwd: string, id: string): boolean {
	const p = pathOf(cwd);
	if (!existsSync(p)) return false;
	try {
		const raw = JSON.parse(readFileSync(p, "utf-8")) as { entries?: { id?: string }[] };
		const entries = Array.isArray(raw.entries) ? raw.entries : [];
		if (!entries.some((e) => e.id === id)) return false;
		const tmp = `${p}.tmp`;
		writeFileSync(tmp, JSON.stringify({ ...raw, entries: entries.filter((e) => e.id !== id) }, null, 2));
		renameSync(tmp, p);
		return true;
	} catch {
		return false;
	}
}
