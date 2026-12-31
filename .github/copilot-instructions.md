# ClawAI instructions for GitHub Copilot

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../rules/65-akinator-runs-on-every-change.md)).**
>
> **Every big task runs as parallel slices, with no reminder ([rule 48](../rules/48-lint-and-test-only-what-changed.md#parallel-slices)).** One orchestrator splits, reviews, merges and commits; at least 3 to 4 sub-agents per big feature, refilled as they finish. Haiku reads (never QA), Sonnet normal, Opus hard; medium effort.

Every chat opens with the progress board, re-sent every 2 minutes while work runs ([rule 79](../rules/79-every-progress-answer-shows-the-board.md)).

**VERY STRICT ([rule 52](../rules/52-every-schema-ships-a-migration.md)):** `apps/<service>/deprecated-prisma7-migrations/` is reference only, never run, edited, copied or named.

Read [`AGENTS.md`](../AGENTS.md) first. It is the canonical router: authority order, how a change lands, the
prohibitions and where everything lives.
