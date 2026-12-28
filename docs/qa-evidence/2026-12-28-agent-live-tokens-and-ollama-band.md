# QA evidence - agent-live-tokens-and-ollama-band

Batch: agent-live-tokens-and-ollama-band
Date: 2026-12-28
Commits: the commit that adds this file
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                  |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | in a Linux container: `npx vitest run runtime-v2 model-cost-band access-control --maxWorkers=4`: 82 files, 992/992                                  |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `npm run typecheck` in apps/claw-chat-service: no errors; lint runs in the commit and push hooks                                                    |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no local stack was started for this slice, and nothing is tested against production                                                                 |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | no UI in this repository changed; the coding-agent panel renders the new fields in its own change                                                   |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec covers a Runtime V2 run or the model picker band, and no stack was started                                                              |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN        | covered only by unit specs (plan classes, admin, PAYG versus no cost); no live walk per role                                                        |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | backend only; no layout changed                                                                                                                     |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | the live count and the band were not watched in a running editor                                                                                    |
| L09  | Product verification (it does what the owner asked, edge cases decided) | NOT_RUN        | owner check after the panel renders the counts                                                                                                      |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_RUN        | specs show the send gate, coverage and charges unchanged and the cost key PAYG only; no live money walk                                             |
| L11  | Regression (neighbouring features still work)                           | NOT_RUN        | only the neighbouring chat-service specs listed in L01 were run locally; GitHub CI runs the rest                                                    |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN        | reviewed by reading: the payload holds integers only, the journal is read by its owner, no rate or provider is added; no abuse test or scan was run |
| L13  | Performance and accessibility                                           | NOT_RUN        | not measured; one more journal write per model call and a few more pairs in the one batched price lookup                                            |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing text changed                                                                                                                         |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | docs updated (service-guide-chat, ADR-078); GitHub checks are read after the push                                                                   |

## Findings

- Fixed: the agent run journal carried no token counts (`run.usage` had the PAYG cost only).
- Fixed: a priced Ollama connector model showed the FREE band, because the picker asked routing's `OLLAMA` (local runtime) rows.
- Open, not changed (it changes access): the plan send gate (`getCostClass('OLLAMA', ...)`) and the free-plan price limit still read those cloud models as free, so a class-limited plan may use a dear Ollama cloud model. Owner decision.
- Open, client: released coding agents fail a sub-agent whose summed `inputTokens` + `outputTokens` pass `budget.maxTokens`, so the new counts use `turn*` names.

## Open gaps

- L03, L05, L06, L08, L11, L12, L13: not run for this slice; the lead closes them with the panel change on a local stack.
- L04, L09, L10: owner or lead check once the panel renders the counts.
- L15: GitHub checks, read by the lead after the push.
