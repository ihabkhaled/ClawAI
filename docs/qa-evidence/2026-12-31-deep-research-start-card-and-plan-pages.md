# QA evidence - deep-research-start-card-and-plan-pages

Batch: deep-research-start-card-and-plan-pages
Date: 2026-12-31
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                                                              |
| ---- | ----------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | vitest, changed areas: frontend 226 files 6084 passed and 1 timeout under load that passed alone (1448/1448); auth plans 539 passed, 52 skipped; chat 705 passed, 10 skipped; research 1242 passed, 148 skipped |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS    | `tsc --noEmit` and `oxlint` on changed files clean in frontend, auth, chat and research; no production build was run                                                                                            |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN | no running stack; no new route                                                                                                                                                                                  |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN | no running stack                                                                                                                                                                                                |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | the e2e specs need a running stack                                                                                                                                                                              |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN | plan cases (paid, default, trial) are unit tested only; no role walked in an app                                                                                                                                |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | dialog and admin form not viewed on devices or right to left                                                                                                                                                    |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN | price rule 2 is off and there is no running stack                                                                                                                                                               |
| L09  | Product verification (it does what the owner asked, edge cases decided) | NOT_RUN | the dropdown caption, usage row and buy card still describe the monthly count                                                                                                                                   |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_RUN | not walked against a ledger; no option is on sale                                                                                                                                                               |
| L11  | Regression (neighbouring features still work)                           | PASS    | the four workspaces suites above, chat surface body specs included                                                                                                                                              |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS    | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED; option lines are shape checked at chat and research and priced by auth; the catalogue never carries the cost cap or the raw switch                         |
| L13  | Performance and accessibility                                           | NOT_RUN | not measured                                                                                                                                                                                                    |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | new words in 13 locales, key types checked by tsc and the i18n tests; not read by native speakers                                                                                                               |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN | `npm run docs:checks` OK; knowledge:build and GitHub gates belong to the lander                                                                                                                                 |

## Findings

Found by reading: under price rule 2 the chat box decided from the monthly count and would have sent no budget. It now follows the quote.

## Open gaps

L03, L04, L05, L06, L07, L08, L09, L10, L13, L15: the lander and the browser check, before the price switch.
