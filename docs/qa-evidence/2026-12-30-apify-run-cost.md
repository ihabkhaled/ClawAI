# QA evidence - apify-run-cost

Batch: apify-run-cost
Date: 2026-12-30
Commits: the commit that adds this record
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                               |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Linux container: research-service vitest 355 files passed, 3 skipped, 4838 tests passed, 42 skipped              |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | research-service tsc --noEmit and build clean, oxlint of changed files 0 warnings, tunables:check OK             |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | not deployed; the delay was measured on two real runs (0 or start fee at the end, the full charge 10 s later)    |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no screen changed                                                                                                |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec covers vendor money                                                                                  |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no route, permission or plan limit changed                                                                       |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | backend only                                                                                                     |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs a deployed admin Try of an Apify row                                                                       |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | specs: a charge posted late is booked (6050 micro-USD); a failed second read keeps the results and books the cap |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | booked money can only be equal to or higher than before; caps fail closed                                        |
| L11  | Regression (neighbouring features still work)                           | PASS           | the full research-service suite passed, including the vendor read and platform read chain specs                  |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN        | no new input, route or host; the scanners were not run for this slice                                            |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | 12 s added to a job-only actor run, no screen                                                                    |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no string added                                                                                                  |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | service guide and change record updated; GitHub gates are read after the push                                    |

## Findings

Apify posts a pay-per-event charge 3 to 10 seconds after a run ends; the client booked it before that.

## Open gaps

L03, L05, L08, L12 and L15: the pre-push gates, then one admin Try of an Apify row after deploy. A failed or
timed-out run can still be booked before the vendor posts its charge.
