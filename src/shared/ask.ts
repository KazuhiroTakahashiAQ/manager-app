// 人への構造化した問い（state/ui/ask-<YYYYMMDD-HHMMSS>.json）。DOM・ファイルに触れない純関数。
// 形式は vault の docs/schema.md。セッションが人に問うときに書き、アプリが縦タブの「!」と回答 UI に出す。回答は handoff の経路で
// そのセッションに「人の発言」として貼る（cross-session message は人の権限を持たないので使わない）。

export type AskOption = { label: string; detail: string; recommended: boolean };
export type AskStatus = "open" | "answered" | "expired" | "moved";
export type Ask = {
	/** ファイル名の ask-<id>.json の <id> */
	id: string;
	/** 宛先と同じ形式: main / system / self / tasks/<名>.md */
	from: string;
	task: string;
	question: string;
	options: AskOption[];
	free: boolean;
	due: string;
	created: string;
	status: AskStatus;
	answer: string;
	/** hook が書き忘れを補って自動生成した問い */
	inferred: boolean;
};

const pad = (n: number) => String(n).padStart(2, "0");
const isoLocal = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
export const localStamp = (d: Date): string => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

/** "20261201-090507" → ISO（読めなければ null） */
export function createdFromId(id: string): string | null {
	const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})/.exec(id);
	return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}` : null;
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** ファイルの中身 → 問い。question が無い・壊れていれば null。options は文字列の配列も読む */
export function parseAsk(raw: unknown, file: string, now: Date): Ask | null {
	const m = /^ask-(.+)\.json$/.exec(file);
	if (!m || !raw || typeof raw !== "object" || Array.isArray(raw)) return null;
	const v = raw as Record<string, unknown>;
	const question = str(v["question"]).trim();
	if (!question) return null;
	const opts: AskOption[] = Array.isArray(v["options"])
		? (v["options"] as unknown[]).flatMap((o) => {
				if (typeof o === "string" && o.trim()) return [{ label: o.trim(), detail: "", recommended: false }];
				if (o && typeof o === "object" && str((o as Record<string, unknown>)["label"]).trim()) {
					const x = o as Record<string, unknown>;
					return [{ label: str(x["label"]).trim(), detail: str(x["detail"]).trim(), recommended: x["recommended"] === true }];
				}
				return [];
			})
		: [];
	const status = ["open", "answered", "expired", "moved"].includes(str(v["status"])) ? (str(v["status"]) as AskStatus) : "open";
	return {
		id: m[1]!,
		from: str(v["from"]),
		task: str(v["task"]),
		question,
		options: opts.slice(0, 8),
		free: v["free"] !== false,
		due: str(v["due"]),
		created: str(v["created"]) || createdFromId(m[1]!) || isoLocal(now),
		status,
		answer: str(v["answer"]),
		inferred: v["inferred"] === true,
	};
}

/** ask の from → ターミナル（タブ）の id。読めなければ null */
export function askTermId(from: string): string | null {
	if (from === "main" || from === "system" || from === "self") return from;
	return /^tasks\/[^/]+\.md$/.test(from) ? `task:${from}` : null;
}

/** 回答を、そのセッションに人の発言として貼る handoff（既存の配達経路。本文は [人の回答] で始める） */
export function answerHandoff(ask: Ask, answer: string): { to: string; from: string; brief: string } {
	const q = ask.question.replace(/\s+/g, " ").trim();
	return { to: ask.from, from: "人", brief: `[人の回答] 質問: ${q.length > 140 ? `${q.slice(0, 139)}…` : q}\n回答: ${answer.trim()}` };
}

/** 期限切れか日付またぎか（open のままのものを messages へ移す判定）。maxHours を過ぎた・作成日が今日でない・due を過ぎた */
export function isStale(ask: Ask, now: Date, maxHours = 12): boolean {
	if (ask.status !== "open") return false;
	const created = new Date(ask.created);
	if (Number.isNaN(created.getTime())) return false;
	const sameDay = created.getFullYear() === now.getFullYear() && created.getMonth() === now.getMonth() && created.getDate() === now.getDate();
	if (!sameDay || now.getTime() - created.getTime() > maxHours * 3600_000) return true;
	if (ask.due && /^\d{4}-\d{2}-\d{2}/.test(ask.due)) {
		const due = ask.due.length > 10 ? new Date(ask.due) : new Date(`${ask.due}T23:59:59`);
		return !Number.isNaN(due.getTime()) && due.getTime() < now.getTime();
	}
	return false;
}

/** 期限切れの問いを messages/（kind=確認）のノートにする。ファイル名と本文 */
export function askToMessage(ask: Ask, now: Date): { name: string; content: string } {
	const slug = ask.question.replace(/[\s/\\:*?"<>|#^\[\]]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24) || "問い";
	const ymd = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
	const name = `${ymd}-${pad(now.getHours())}${pad(now.getMinutes())}-ask-${slug}.md`;
	const opts = ask.options.map((o) => o.label);
	const fm = [
		"---",
		"type: message",
		"kind: 確認",
		"status: 未読",
		"priority: 中",
		`due: ${ask.due}`,
		`task: ${ask.task ? JSON.stringify(ask.task) : ""}`,
		"reply:",
		`from: ${ask.from}`,
		`options: ${JSON.stringify(opts)}`,
		`created: ${isoLocal(now).slice(0, 16)}`,
		"---",
	].join("\n");
	const body = ["## 要件", ask.question, ...(ask.options.length ? ["", "## 選択肢", ...ask.options.map((o) => `- ${o.label}${o.detail ? `: ${o.detail}` : ""}${o.recommended ? "（推奨）" : ""}`)] : []), "", `（対話中の問い ask-${ask.id} が日付またぎ・期限切れで未回答だったため、messages に移した。返事は reply に 1 行で）`, ""].join("\n");
	return { name, content: `${fm}\n${body}` };
}
