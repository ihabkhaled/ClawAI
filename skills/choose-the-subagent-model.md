# Skill — choose the subagent model

Runbook before every delegated agent, task or background run, in ANY coding agent (Claude Code, Codex, Cursor, Kimi,
Gemini, DeepSeek, GLM, Mistral, Qwen, Copilot, ...). Canonical rule: [`rules/64`](../rules/64-subagent-model-selection.md).
Tiers: R = the vendor's smallest fast model (Claude: Haiku 5.5), S = the strong everyday model (Sonnet 5.6), O = one step
above (Opus 5.6), X = costliest flagship (never).

## Pick in 10 seconds

| The agent will…                                                          | Model                                         |
| ------------------------------------------------------------------------ | --------------------------------------------- |
| only read: audit, search, gain context, map code, summarise docs/logs/CI | `haiku` (Haiku 5.5)                           |
| write or change code, migrations, tests, shipped docs                    | main model (omit `model`), or `sonnet`/`opus` |
| run QA: Playwright, manual, API, automation testing                      | main model (omit `model`), or `sonnet`/`opus` |
| validate or satisfy a gate                                               | ladder below, start at `haiku`                |
| you are unsure which of the above                                        | ASK the owner (template below)                |

Never `fable`, never `xhigh`/`max`. A `fork` inherits the main model; under a Fable-class main model use a fresh
agent with an explicit `model`.

## Gate ladder (move up only after a real failure with a named error)

1. `haiku` → 2. `sonnet` → 3. `sonnet` with `effort: "high"` → 4. `opus` with `effort: "low"` or `"medium"` → **stop and ask**.
   Each step tries a different approach (rule 30). Write the step number in the brief and the report.

## Ask the owner

Use exactly: `<Model X> at <effort> failed on <gate>: <exact error>. Try <Model Y> at <effort Z>? Approve, or tell me what to do.`

## Run a big task as a cycle

Owner standing order, 2026-12-29 ([rules/48](../rules/48-lint-and-test-only-what-changed.md) item 10). Any kind of work, UI included.

Numbers: **at least 4 to 5 running**. One big task = 4 to 5 parts; 3 to 4 tasks = about 3 parts each. Never idle.

1. Cut the work into those parts and write the list, with the files each part owns.
2. Start at least 4 to 5 sub-agents, in one message so they run in parallel.
3. When one ends, check its result and start the next part in the same turn.
4. When a task is finished, cut the next one the same way. Never stop while work remains.

With the ClawAI coding agent, each sub-agent drives it through its own part. Limits:

- One owner per file.
- Sub-agents never run git; the lead integrates and commits.
- No edits to a tree a release gate is reading: wait for the gate to end.
- One agent window, one mouse and keyboard: one sub-agent drives it at a time. Hand it over in turn.

## Brief checklist

Name the model and the reason, the scope, what is read-only, "no git commands" when others edit the tree, and the
report length. One small change: at most two agents at once. Otherwise at least 4 to 5, each with explicit file ownership (the cycle
above), and the lead integrates.
