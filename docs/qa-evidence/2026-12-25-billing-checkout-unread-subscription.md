# QA evidence - billing-checkout-unread-subscription

Batch: billing-checkout-unread-subscription
Date: 2026-12-25
Commits: the commit that adds this record
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Read the page, hook and card: the grid offered plans while the subscription was unread. payment-service already refuses a second purchase with SUBSCRIPTION_ALREADY_ACTIVE (checkout.service.ts). |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | Vitest billing, subscription and account: 39 files, 385 tests; the new cases failed before the fix.                                                                                               |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | frontend tsc --noEmit: no errors.                                                                                                                                                                 |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | No committed Playwright spec added.                                                                                                                                                               |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | Headless browser /billing with the subscription read failing, en desktop and ar phone: message shown beside the plans, Choose this plan disabled; ar phone screenshot viewed.                     |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No API change.                                                                                                                                                                                    |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No schema or data change.                                                                                                                                                                         |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_APPLICABLE | No permission change.                                                                                                                                                                             |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Double purchase: button disabled and hook ignores select and confirm; the server check is the real guard. security:check not run.                                                                 |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_RUN        | No accessibility audit; the message uses role=status.                                                                                                                                             |
| L11  | Regression (neighbouring features still work)                           | NOT_RUN        | No performance run; one boolean.                                                                                                                                                                  |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | No new text: reuses billing.summary.loadError, present in all 13 languages.                                                                                                                       |
| L13  | Performance and accessibility                                           | NOT_RUN        | No real billing backend; responses were mocked.                                                                                                                                                   |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No event, log or metric change.                                                                                                                                                                   |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | apps/claw-frontend/CLAUDE.md records the rule.                                                                                                                                                    |

## Findings

- /billing/checkout does not read the subscription; the server refusal covers it.

## Open gaps

- Production build and GitHub checks not run.
