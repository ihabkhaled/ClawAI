# QA evidence - billing-load-error

Batch: billing-load-error
Date: 2026-12-25
Commits: the commit that adds this record
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                         |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `npx vitest run billing --maxWorkers=4`: 32 files, 320/320, including the new read-failed case in billing-page.test.tsx                                                                    |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `npx tsc --noEmit -p apps/claw-frontend/tsconfig.json` no errors; oxlint and prettier by the commit hooks. Production build not run locally                                                |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | no API or server behaviour changed                                                                                                                                                         |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS           | headless Chromium, `next dev`, faked /api/v1 with /billing/me answering 503: en, ar, de at 390 and 1440 px show the load message and no free-plan card; billing-down-ar-phone looked at    |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no committed browser spec covers the billing page read failure                                                                                                                             |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | the card branch reads only subscription and error state: free (null, no error) keeps the Free card, a given plan and a paid plan are unchanged (billing-page and billing-components tests) |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | only 390 and 1440 px portrait; no landscape or tablet run                                                                                                                                  |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | billing page with the billing read down says the plan could not be loaded (L04)                                                                                                            |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | cached subscription data with a failed refetch keeps showing the plan; only an unread subscription shows the message                                                                       |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | no price, limit or plan claim added; the change removes a false claim                                                                                                                      |
| L11  | Regression (neighbouring features still work)                           | PASS           | the billing folder tests in L01                                                                                                                                                            |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | fixed translated string, no new input, route or secret                                                                                                                                     |
| L13  | Performance and accessibility                                           | NOT_RUN        | no accessibility audit run; the message has role=alert                                                                                                                                     |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | billing.summary.loadError added to 13 locales; ar checked in the browser                                                                                                                   |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | frontend CLAUDE.md updated; GitHub gates are read by the lead after the push                                                                                                               |

## Findings

- The plan grid marks no plan as current while the subscription is unread. Choosing a plan in that state still opens the new-checkout path; not changed here.

## Open gaps

- L05, L07, L13, L15 as above.
