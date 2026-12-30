# QA evidence - dr-deep-search-booking-per-request

Batch: dr-deep-search-booking-per-request
Date: 2026-12-30
Commits: the commit that adds this record
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                             |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | research-service vitest src/modules/deep-research, search, common: all pass on the newest main; 5 of the booking cases failed before the change. Run with a temporary oxc decorator config (Smart App Control blocks SWC here) |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit exit 0 and oxlint exit 0 in claw-research-service; prettier clean; build left to CI                                                                                                                               |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no stack was started and no paid search may be called; the path is proven with the real services and a counting fake vendor                                                                                                    |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no screen changed                                                                                                                                                                                                              |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no existing e2e spec covers search booking; CI e2e runs on push                                                                                                                                                                |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no route, permission, plan gate or allowance changed                                                                                                                                                                           |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen changed                                                                                                                                                                                                              |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_APPLICABLE | internal cost ledger only                                                                                                                                                                                                      |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | one-call, paged, cached, two-request, refused, capped, failed, unsaved and rate-limited calls each have a case                                                                                                                 |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | ledger calls and cost equal the fake vendor count in every case; over-booked and under-booked cases now both match                                                                                                             |
| L11  | Regression (neighbouring features still work)                           | PASS           | the run in L01 includes direct search and its money checks                                                                                                                                                                     |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | security:check on the changed tree: 7 PASS, 0 FAIL, 0 SKIPPED, 1 INFO; the error details gain a request count and nothing else                                                                                                 |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | no extra call, query or screen                                                                                                                                                                                                 |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing text                                                                                                                                                                                                            |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | service guide and change record updated; GitHub gates are read after the push                                                                                                                                                  |

## Findings

Fixed: the booking mismatches recorded in 2026-12-30-dr-w0-booked-calls-and-paused-status.md.

## Open gaps

L03, L05, L15: whoever lands the change, after the push.
