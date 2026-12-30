# Context — subagent model ladder

One page for EVERY agent and tool (Claude Code, Codex, Cursor, Kimi, Gemini, DeepSeek, GLM, Mistral, Qwen, Copilot, ...).
Tiers: R = smallest fast model, S = strong everyday model, O = one step above S, X = costliest flagship (never). Rule: [rules/64](../rules/64-subagent-model-selection.md). Skill: [skills/choose-the-subagent-model.md](../skills/choose-the-subagent-model.md).

- **How many: at least 4 to 5 running, never idle.** One big task = 4 to 5 parts; 3 to 4 tasks = about 3 parts each; one ends, the next starts. Own files, no git, no edits under a running gate, one driver for the single agent window. [rules/48](../rules/48-lint-and-test-only-what-changed.md) item 10.
- Names below are Claude Code's; in any other tool use the matching tier (R, S, O) from rule 64.
- Read, audit, search, gain context, summarise: tier R, **Haiku 5.5** (`haiku`).
- Write code, tests, migrations; QA by Playwright, manual, API, automation: **main model** (omit `model`) or `sonnet` / `opus`. Never Haiku.
- Gates: Haiku 5.5 → Sonnet 5.6 → Sonnet 5.6 high effort → Opus 5.6 low/medium effort → ask the owner.
- Owner, 2026-12-30: subagents run at high effort; Opus hard, Sonnet normal, Haiku very easy.
- Fable-class only when the owner orders it (now: planning). Never `xhigh`/`max`. Unsure or confused: ask the owner
  (`<Model X> at <effort> failed on <gate>: <error>. Try <Model Y> at <effort Z>?`).
- Model ids: Haiku 5.5 `claude-haiku-5-5`, Sonnet 5.6 `claude-sonnet-5-6`, Opus 5.6 `claude-opus-5-6`.

Review when: rule 64 changes, or a model on the ladder is released or retired.
