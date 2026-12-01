# ADR-248: Research depth and budgets are enforced where the run happens, and every call is ledgered

- Status: Accepted (2026-12-01). Built and checked on the local stack; not deployed.
- Plan: [research engine](../implementation/autonomous-research-engine-plan.md), batch B8, owner decisions §8.
- QA: [research-governance](../qa-evidence/2026-12-01-research-governance.md).
- Code: `apps/claw-research-service/src/modules/governance/`, `.../modules/metrics/`.

## Context

1. Depth 0-5 sizes a research run, but nothing tied a depth to a plan. chat-service clamped to 3 for everyone, and
   research-service accepted 5 from any caller of the run routes.
2. Nobody could say what research cost a user or a Thread, or how often a search provider failed. The breaker and its
   counters were in memory and shown nowhere.
3. The owner allows levels 4 and 5 only with per-plan bounds, level 5 off until an admin switches it on.

## Decision

1. **One enforcement point.** `ResearchManager.run` is the only path every caller takes (chat, Threads, the admin run
   page), so research-service admits the depth there, before any call is spent. A caller cannot raise it. A lowered
   depth is written into the bundle's warnings with its reason; it is never silent.
2. **Settings are rows, not env vars.** `research_governance_config` (level 5 switch, fallback cap, the six depth
   rows, estimated unit prices) and `research_plan_limits` (per plan: deepest level, deep runs per user per UTC
   month, optional money budget per user per UTC month). Plan rows are seeded create-if-missing from the owner's
   decision: Free 2, Starter 3, Plus and Pro 4, Team and Scale 5.
3. **Deep means bounded or refused.** Levels 4 and 5 need a plan row, one of its monthly deep runs and, when a money
   budget is set, room for the run's upper estimate beside what running deep runs already hold. The check and the
   ledger insert happen in one transaction under a per-user advisory lock, so parallel runs cannot take the last deep
   run twice (measured: 12 runs started together against a limit of 3 gave exactly 3).
4. **What cannot be checked is not allowed.** An unreadable plan or an unwritable ledger gives at most level 3, which
   is what every user could reach before. A research run never fails because bookkeeping failed.
5. **A spent money budget does not stop research.** It lowers every run to level 1 until the next UTC month.
6. **The ledger counts delivered calls.** One row per run (user, chat thread or background job reference, depths,
   search, platform, fetch and extraction calls) and one row per user per day for calls made outside a run. It counts
   exactly what the plan allowance consumed. It holds ids and counts only, never a query, URL or page text. Kept 400
   days.
   A run whose own row could not be opened (a lock timeout, a short database fault) adds what it spent to the user's
   day row, so those calls are still counted once and still count against the money budget. The upper estimate held for
   a deep run includes the two caption files of ADR-243.
7. **Money is an estimate.** Cost is the count times the admin's unit price at the time of the call. Every price
   starts at zero: no vendor price is invented in code. The page says so while no price is set.
8. **Metrics carry enums only.** `GET /api/v1/metrics` on research-service (internal, no nginx route), scraped by the
   `claw-research` job, drawn by the `claw-research` Grafana dashboard. Per-user and per-Thread figures live in the
   database and the admin page, never in a metric label (rules/19).
9. **chat-service now sends depth 0-5** (`RESEARCH_MAX_DEPTH` 3 to 5). Search rounds stay capped at 3. Because the
   bound lives in research-service, research-service deploys first.

## What L4 and L5 are, honestly

They are the existing depth rows (10 and 14 queries, 16 and 20 pages per run, plus the Google budget of ADR-228),
now reachable and bounded. The plan's first sketch of 100 to 1,000 queries per investigation is **not built**: it
needs an asynchronous research job with its own progress and stop rules, and no such bound can be enforced in the
synchronous run that exists.

## Consequences

- Free stays at most level 3, as before this release. The plan proposed level 2; lowering it waits for the owner's
  approval and is one admin setting on the research budgets page.
- Plus and above can now reach level 4, which costs more paid searches per run (ADR-228: 6 Google searches at depth 4
  against 4 at depth 3).
- A deep run is one run, so a three-round turn can use three of the month's deep runs. The starting counts (Plus 20,
  Pro 40, Team 60, Scale 100) are this change's own defaults, not an owner number; an admin changes them on
  `/research/governance`.
- One entitlements lookup per run at depth 2 or more.
- A process that dies mid-run leaves a RUNNING row with no counts. It still counts as a deep run; its money hold
  expires after 15 minutes.
- Provider health on the admin page counts since the process started. History is in Prometheus (30 days).
- A Threads generation job sends no chat thread, so its cost is grouped by its job reference (`correlationId`), not by
  the published Thread's title.

## Rejected

- **Enforcing in chat-service:** Threads and the admin run page would bypass it.
- **Metric labels per user:** unbounded series in a store kept for 30 days.
- **Shipping provider list prices as defaults:** they change and differ per contract; a wrong number shown as cost is
  worse than "no price set".
