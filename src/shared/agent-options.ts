// worker の定義（.claude/agents/*.md）の frontmatter で選べる model / effort（画面と bun の検証で共有）。
export const AGENT_MODELS = ["sonnet", "opus", "haiku", "inherit"] as const;
export const AGENT_EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
