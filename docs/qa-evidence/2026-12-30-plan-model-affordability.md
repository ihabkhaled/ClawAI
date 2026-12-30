# QA evidence - plan-model-affordability

Batch: plan-model-affordability
Date: 2026-12-30
Commits: the commit that adds this record
Verdict: PARTIAL

| Lane | What                                                                    | Status  | Evidence or reason                                                                                        |
| ---- | ----------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | auth 1165 passed; routing 6845; chat 16076; live 5690; shared-entitlements 314; frontend 19929, 0 failed  |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS    | `tsc --noEmit` and lint clean in auth, routing, chat, frontend; build left to CI                          |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN | no live stack in this batch                                                                               |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN | no live stack; the new admin page was not opened in a browser                                             |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | no e2e spec run                                                                                           |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN | routes use ADMIN plus ADMIN_PLANS_MANAGE; not exercised with real roles                                   |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | needs a browser                                                                                           |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN | needs a deployed build                                                                                    |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS    | rule spec: price both ways, model price, N, period, top plan, overrides                                   |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS    | no price, hold or charge changed; switch default off; copy updated in 13 locales                          |
| L11  | Regression (neighbouring features still work)                           | PASS    | the suites in L01, 0 failed                                                                               |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS    | new admin routes guarded; internal price list behind the service token; security:check run                |
| L13  | Performance and accessibility                                           | NOT_RUN | one cached price list per 60 s and one price query per entitlements read while on; not measured           |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | namespace planAffordability, setting text and pricing copy in 13 locales; type check and guard tests pass |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN | ADR-350 and guides updated; GitHub checks read after the push                                             |

## Findings

1. Fixed: main's frontend test for research error codes failed on `JOB_MONEY_REFUSED` since 0144b96a6f.

## Open gaps

- Which models each live plan loses was not listed: it needs the live preview page.
- The 75/25 input share is an assumption, not measured usage.

## Security follow-up (2026-12-30)

Three medium findings fixed: force-off with no price row, fail-open of manual force-off, media adapter aliases.
Auth plans and entitlements specs: 818 passed, 53 skipped. Not run live.
