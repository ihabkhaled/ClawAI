# QA evidence - price-notice-card

Batch: price-notice-card
Date: 2026-12-25
Commits: (fill in after committing)
Verdict: PARTIAL

| Lane | What                                                                    | Status  | Evidence or reason                                                                                          |
| ---- | ----------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | red first, then auth price-change-notice 82 passed 7 skipped; frontend plans and i18n 87 files, 4458 passed |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS    | auth and frontend tsc, oxlint, prettier, tunables:check                                                     |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS    | rehearsal on throwaway PostgreSQL, real auth and payment: 12 due, 12 mailed to a fake server, second run 0  |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN | the card was rendered in component tests only                                                               |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | no committed e2e spec covers the admin plans card                                                           |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN | the route and its admin guard are unchanged                                                                 |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | no browser pass on the admin page                                                                           |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN | the owner has not seen the card                                                                             |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS    | specs: off, no mail server, stuck, no run, unreachable, older auth                                          |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS    | counts only; no price or money limit on the card                                                            |
| L11  | Regression (neighbouring features still work)                           | PASS    | plans page, plan components and i18n specs in L01                                                           |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN | security:check not run; no new route, input or secret                                                       |
| L13  | Performance and accessibility                                           | NOT_RUN | one extra read on the admin page; not measured                                                              |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | 13 locales, guard specs; no native-speaker review                                                           |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN | documents updated; nothing is pushed                                                                        |

## Findings

- The mail client called payment-service without /api/v1, so no mail could ever be sent. Fixed, spec corrected.
- The price mail settings had no admin text, which fails the frontend guard spec. Fixed in its own patch.

## Open gaps

- L05: no committed spec covers this page. L08: the owner. L13: not measured. L15: the window that lands it.
