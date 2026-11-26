// ダッシュボード先頭の「聞かれていること」カード（人への問い合わせ。messages/ の from あり・未回答）の小さな判定。
// 中身は bun 側 RPC inquiries（状態が変わるたびに読み直す）。

/** 件数のバッジ（0 件なら出さない） */
export function inquiryBadge(count: number): string {
	if (count <= 0) return "";
	return count > 9 ? "9+" : String(count);
}

/** 返信欄の入力が送れる形か（空白だけは送らない） */
export function canSendReply(text: string): boolean {
	return text.trim() !== "";
}
