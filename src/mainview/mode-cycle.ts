// dock の表示。mgr のタブだけ GUI（関係図）を先頭に持ち、⌘J で GUI → Claude → Shell → File → GUI と循環する。
// ほかのタブは従来どおり Claude → Shell → File → Claude。

export type Mode = "gui" | "claude" | "shell" | "file";

export function nextMode(current: Mode, hasGui = false): Mode {
	if (current === "gui") return "claude";
	if (current === "claude") return "shell";
	if (current === "shell") return "file";
	return hasGui ? "gui" : "claude";
}
