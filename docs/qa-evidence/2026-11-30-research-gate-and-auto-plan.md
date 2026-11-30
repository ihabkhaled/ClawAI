# QA evidence - research-gate-and-auto-plan

Batch: research-gate-and-auto-plan
Date: 2026-11-30
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

Scope: two plan-gate leaks, in claw-research-service and claw-routing-service only. Local dev stack. No production,
no browser, no git, no container restart or rebuild.

1. `POST /research/search` and `/research/fetch` asked only for `RESEARCH_USE`. The coding agent calls them
   directly, so a plan with research off could still search and read pages.
2. Routing published an off-plan pick unchanged when the plan allowed none of its candidates, and chat-service
   dials a web AUTO decision without asking the plan again.

How the live research check was run: the research dev container has an orphan `node dist/main.js` (PID 2825,
`ppid=1`, started about 12.5 hours before the run) that still holds port 4016, so `https://claw.local` serves the old
research code there (the new build logged `EADDRINUSE`). That gave the "before" result. The "after" result came from
a temporary second process of the new build on port 4999 inside the same container, stopped afterwards. The orphan was
left running. The live script is a one-off outside the repository; it created two throw-away users and a throw-away
private plan per run and deleted the users. Four retired private plans `qa-gate-*` remain in the local auth database.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---- | ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Failing first: `research-routes-plan-gate.spec.ts` (real HTTP app, global PermissionGuard, guards, pipes, filter) 6 of 14 failed on the old code (200 for a research-off plan, 400 before any plan check, 200 with the plan unreadable on the second read). `routing.plan-gate.spec.ts` (real message.created consumer and RoutingManager) failed on the old code, publishing ANTHROPIC/claude-sonnet-4 plus 5 off-plan fallbacks to a Free payload. After: `npx vitest run` in apps/claw-research-service 111 files, 1300 tests passed; in apps/claw-routing-service 142 files, 2215 tests passed |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `npm run typecheck` clean in both services; `eslint --max-warnings 0` on the exact changed .ts files prints nothing. `prettier --write` on the two new specs by exact path; the other flagged files differ from prettier output only by CRLF (`diff --strip-trailing-cr` is empty). Both dev containers compiled the new code (`npm run build`); routing logged "Nest application successfully started" and serves it, research started to the listen step and the temporary instance served it                                                                                                    |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | Scripted HTTP calls. Research before (https://claw.local, old process): research-off plan, `/research/fetch` 200 and 1 fetch job. After (port 4999): fetch 403 PLAN_FEATURE_DISABLED, search 403, bad body 403, crawl 403, research plan 200, service route 200, user token on the service route 401; fetch jobs stayed 1 and search runs 0. 13/13. Routing, 7/7; log: `planModelGate: off-plan ANTHROPIC/claude-sonnet-4 replaced by [the UNAVAILABLE refusal] refusal=MODEL_NOT_ALLOWED_FOR_PLAN`                                                                                                |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | The batch brief forbids opening a browser or window, so the refused chat bubble was read from the database and not looked at on screen                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | Existing `NODE_EXTRA_CA_CERTS=certs/rootCA.pem node --env-file=.env scripts/qa/live-shared-meter.mjs` with the real headless coding agent, run after the routing change: 88/88, including "agent run (AUTO) is admitted and completes on a cost-class plan" (routed GEMINI/models/gemini-2.5-flash-lite) and the client routing header refused with 403. One earlier attempt stopped at admin login 502 while auth was reloading another change                                                                                                                                                    |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN        | Live: a Free user and a throw-away plan (research off, DENY_ALL, then a one-model list), anonymous and user-token abuse. No paid and no administrator account ran these two paths live; admin pass, ALLOW_ALL, LEGACY_UNRESTRICTED, ALLOW_LIST, cost-class and unknown modes are covered by specs                                                                                                                                                                                                                                                                                                  |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No UI change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | Live, one user per case: a research-off plan cannot search or read a page; AUTO on a plan allowing no model gets an error reply from provider UNAVAILABLE with 0 tokens; with only GEMINI/gemini-2.5-flash-lite allowed, AUTO answered with it (463 tokens); a Free user's AUTO still answered (GEMINI/models/gemini-2.5-flash-lite)                                                                                                                                                                                                                                                               |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | A spec each: eligible model replaces the off-plan pick (pick plus at most 3); other router-chosen modes gated; manual pick unchanged; image and file requests keep their capability route on a Free plan; LEGACY_UNRESTRICTED and ALLOW_ALL unrestricted for pick and candidates; decorated list ids match; local pick kept on a cost-class plan; a forbidden local pick is refused and not moved to cloud; unreadable eligibility refuses; event with no plan unchanged                                                                                                                           |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Refused research calls added 0 fetch jobs and 0 search runs. The refused AUTO turn left 0 tokens in the user's daily ledger. No paid search call was made (search was only called where it is refused). The shared-meter run kept day, week, month, ledger and usage rows equal on every send. Allowance gap confirmed and written down, not changed: auth logged `record: rejected user=cmx2lgebg002lghqgqx0ykguf feature=WEB_FETCH` at 01:33:20 and the page had been read                                                                                                                       |
| L11  | Regression (neighbouring features still work)                           | PASS           | Both full service suites above; the 88/88 shared-meter run (web send, agent named model, AUTO, tool run, every quota and message-limit refusal); live Free AUTO and the service-token research route                                                                                                                                                                                                                                                                                                                                                                                               |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED (npm audit, gitleaks 8.30.1 working tree, OSV 1464 packages, pinned actions, 0 open code-scanning, Dependabot and secret-scanning alerts). Real entry points: the two user routes refuse before the body is read, fail closed with 503 (spec), a user token on the service route is 401 live, anonymous and foreign-thread agent starts refused in the shared-meter run. Tokens and passwords were never printed                                                                                                                               |
| L13  | Performance and accessibility                                           | NOT_RUN        | Latency was not measured. Added cost: one more entitlements read on each `/research/search` and `/research/fetch` call; routing reads eligible models a second time only when a decision is unsatisfiable                                                                                                                                                                                                                                                                                                                                                                                          |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No new user-facing string; both refusals reuse codes the clients already know                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | Updated: both service guides and workspace CLAUDE.md files, rules/50 item 6, rules/51 item 22, routing engine, authorization-rbac, runtime-crawl threat model, this record. `npm run docs:check` and `npm run knowledge:check` list stale generated files, which also cover other agents' uncommitted work and are left to integration. GitHub alerts read by security:check: 0 open. CI not read: nothing was committed or pushed                                                                                                                                                                 |

## Findings

- Confirmed and fixed: research search and fetch skipped the plan's research gate.
- Also closed by it: chat's lab research gate skips `AUTO`, so a research-off plan could search from a lab on `AUTO`
  (read in code, not run live). Such a turn now answers without the web and carries a research warning.
- Confirmed and fixed: ordinary web AUTO could be answered by a model outside the plan.
- Found and fixed on the way: routing did not treat `LEGACY_UNRESTRICTED` as unrestricted (its cloud-router
  candidate list was empty), and its gate priced `local-ollama` as unpriced, unlike its own candidate path.
- Confirmed, not changed: a `LIMITED` or `DISABLED` `WEB_SEARCH` / `WEB_FETCH` allowance is not enforced, and refused
  units leave no usage row. The seeded plans have both as unlimited. Plans created through the admin API have no rule
  for either (checked in the local database), which auth reads as disabled.
- Seen, not changed: the seeded `RESEARCH_MODE` run limit is read by neither chat nor research.
- Seen, not changed: chat does not read `routingRefusalCode` yet, so web shows `NO_REACHABLE_EXECUTION_MODEL`.
- Seen, not changed: routing never sees a per-model deny row or primary-use flag on a cost-class plan.
- Seen, not changed: the research guard judges an expired trial by the fallback plan; chat refuses an expired trial.

## Chat follow-up (same day, claw-chat-service)

Five changes: `routingRefusalCode` is typed and parsed; a plan refusal from routing fails the turn with
MODEL_NOT_ALLOWED_FOR_PLAN and 403; a lab on AUTO research runs with research NONE on a plan without research; an
agent run's routed `local-ollama` pick is priced as `OLLAMA`; docs. This supersedes the two findings above about a lab
on `AUTO` carrying a research warning and chat not reading `routingRefusalCode`.

- Failing first: 12 of 125 tests in the three touched specs failed on the old code (refusal code dropped, refusal
  answered as NO_REACHABLE_EXECUTION_MODEL, nine lab cases still on AUTO, local pick refused). After: 125 of 125.
- Full chat suite `npx vitest run`: 416 files, 5785 tests passed. Full typecheck with `--incremental false`: exit 0.
  `eslint --max-warnings 0` on the exact changed .ts files: exit 0. Prettier content check per file, ignoring line
  endings: no difference.
- Local-pick premise, read live from chat's container against routing (`qwen3:1.7b`): `local-ollama` answered
  isPriced false; `OLLAMA` answered isPriced true, class FREE. Routing's plan gate asks under `OLLAMA`.
- Live: the dev chat container had rebuilt and its newest node process started after the new build.
  `scripts/qa/live-shared-meter.mjs`: 88/88 checks passed, settled provider cost $0.001243 over 5 rows; AUTO agent run
  routed GEMINI/models/gemini-2.5-flash-lite. The throw-away user was deleted.
- Security: `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED. By spec: only the exact string code changes the
  failure, inside a branch that already calls no model; an explicit research mode still demands the plan; the research
  question fails closed to NONE; a local pick is still refused when the plan lacks the FREE class.
- Not run live: the plan-refusal chat reply, a lab on AUTO for a research-off plan, and a routed local pick on an
  agent run.
- Seen, not changed: the web has no translated chat message for MODEL_NOT_ALLOWED_FOR_PLAN
  (`CHAT_STREAM_ERROR_KEY_BY_CODE` lacks it; the only translation is `chat.threadProgress.startError`), so the live
  event shows `chat.allProvidersFailed` and the stored reply shows the English sentence.
- Seen, not changed: Compare's entry gate still treats AUTO as a research request and refuses it with 403 on a plan
  without research.

## Open gaps

- L04, L06, L13 NOT_RUN, reasons in the table. Owner: the lead's verification round.
- Not run live: the eligible-model substitute after a failed cloud router (spec only), an agent run whose routed
  pick is `UNAVAILABLE`, a lab on `AUTO` research.
- The research dev container still needs a restart to drop the orphan process.
- `npm run knowledge:build` not run. Owner: lead.

Test data: live model spend was a few `gemini-2.5-flash-lite` calls on the local stack, far below 0.10 USD; page
reads were of example.com. Every throw-away user was deleted through its own endpoint.
