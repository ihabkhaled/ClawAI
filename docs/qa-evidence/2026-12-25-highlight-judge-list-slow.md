# QA evidence - highlight-judge-list-slow

Batch: highlight-judge-list-slow
Date: 2026-12-25
Commits: the pack r39 commit
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                        |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | live `vitest run highlights app-di` (pg specs excluded) green, routing `model-cost router-models.module app-di` 373/373; the new 600 and 3000 test is red without the fix |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `tsc --noEmit` 0 and `oxlint --type-aware --deny-warnings` 0 in live and routing; build of shared-types only                                                              |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | real HTTP between live clients, routing and connector controllers on throwaway PostgreSQL, 200 models cold: 600 models 4241 ms to 155 ms, 3000 models 5927 ms to 238 ms   |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no screen, route for users, role or text changes; two server-to-server paths only                                                                                         |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no existing e2e spec drives the judge list with hundreds of models                                                                                                        |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no screen, route for users, role or text changes; two server-to-server paths only                                                                                         |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen, route for users, role or text changes; two server-to-server paths only                                                                                         |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs a deployed stack                                                                                                                                                    |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | three parts of 200 at once: 11343 ms to 315 ms (600 models), 15766 ms to 583 ms (3000); auth was stubbed, its one call per request is not in the numbers                  |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | the batch answers equal the one-by-one answers (test), fallback and unpriced rules are the same code; no rate reaches a user                                              |
| L11  | Regression (neighbouring features still work)                           | PASS           | an older routing answers 404 to the batch and live asks one by one (test)                                                                                                 |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | service-token guard of the controller covers the new route; at most 300 pairs; `security:check` not run for this pack                                                     |
| L13  | Performance and accessibility                                           | PASS           | timings in L03 and L09                                                                                                                                                    |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing text                                                                                                                                                       |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | live and routing service guides updated; GitHub gates not read, nothing pushed                                                                                            |

## Findings

The judge list asked routing for one price per model (200 calls, 8 at a time) and its 500-entry cache emptied above 500 models. Now one call per 200 and room for 5000.

## Open gaps

L05, L08: the lead, on the deployed stack after release.
