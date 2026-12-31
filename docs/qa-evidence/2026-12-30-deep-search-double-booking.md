# QA evidence - deep-search-double-booking

Batch: deep-search-double-booking
Date: 2026-12-30
Commits: the commit that adds this record
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                           |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | reproduced first (2 new specs failed), then Linux vitest deep-: 717 passed, 42 skipped                       |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit clean; lint of changed files --max-warnings 0; build in the pre-push gates                      |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | needs a paid deep research job after deploy                                                                  |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no screen changed                                                                                            |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec covers job cost                                                                                  |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no route, permission or plan limit changed                                                                   |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | backend only                                                                                                 |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | not walked on a deployed build                                                                               |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | a priced row is booked once; a row that cannot page is asked once; failed calls still booked at the estimate |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | job cost and money cap now count a priced search once (was twice); no price or cap setting changed           |
| L11  | Regression (neighbouring features still work)                           | PASS           | all deep-research specs pass                                                                                 |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | npm run security:check 7 PASS 0 FAIL; no new input path                                                      |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | fewer calls, no screen                                                                                       |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no string added                                                                                              |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | service guide updated; GitHub gates are read after the push                                                  |

## Findings

Every priced search was booked twice, and page 2 of a one-call engine was stored and booked with no request.

## Open gaps

L03, L05, L08 and L15: the next deep research run on production, and the checks after the push.
