# Context — subagent model ladder

One page for EVERY agent and tool (Claude Code, Codex, Cursor, Kimi, Gemini, DeepSeek, GLM, Mistral, Qwen, Copilot, ...).
Tiers: R = smallest fast model, S = strong everyday model, O = one step above S, X = costliest flagship (never). Rule: [rules/64](../rules/64-subagent-model-selection.md). Skill: [skills/choose-the-subagent-model.md](../skills/choose-the-subagent-model.md).

- **How many, and who commits:** [rules/48, Parallel slices](../rules/48-lint-and-test-only-what-changed.md#parallel-slices); procedure [skills/run-parallel-slices.md](../skills/run-parallel-slices.md).
- Names below are Claude Code's; in any other tool use the matching tier (R, S, O) from rule 64.
- Read, audit, search, gain context, summarise: tier R, **Haiku 5.5** (`haiku`).
- Write code, tests, migrations, shipped docs; QA by Playwright, manual, API, automation: **main model** (omit `model`) or `sonnet` / `opus`. Never Haiku.
- Test rounds in parallel slices of at most about 10, on 8 to 10 agents (Haiku never runs QA): read-and-compare rounds tier R; running QA, writing tests or fixes, main model or tier S. [rules/48](../rules/48-lint-and-test-only-what-changed.md#parallel-test-rounds).
- Gates: Haiku 5.5 → Sonnet 5.6 → Sonnet 5.6 high effort → Opus 5.6 low/medium effort → ask the owner.
- Owner, 2026-12-30 (latest): Sonnet normal, Opus hard; **medium effort** unless the owner says otherwise.
- Fable-class only when the owner orders it (now: planning). Never `xhigh`/`max`. Unsure or confused: ask the owner
  (`<Model X> at <effort> failed on <gate>: <error>. Try <Model Y> at <effort Z>?`).
- Model ids: Haiku 5.5 `claude-haiku-5-5`, Sonnet 5.6 `claude-sonnet-5-6`, Opus 5.6 `claude-opus-5-6`.

Review when: rule 64 changes, or a model on the ladder is released or retired.
