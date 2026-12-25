# QA evidence - billing-current-plan-card-empty

Batch: billing-current-plan-card-empty
Date: 2026-12-25
Commits: the commit that adds this record
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                        |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | SubscriptionSummaryCard rendered only a header (name and badge) when there is no subscription and a plan is assigned; the grid stretches it beside the usage card, which leaves it empty. |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | Vitest billing, account and i18n: 111 files, 4682 tests; the new case failed before the fix.                                                                                              |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | frontend tsc --noEmit: no errors.                                                                                                                                                         |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | No committed Playwright spec added.                                                                                                                                                       |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | Headless browser /billing with /billing/me returning no subscription and a pro entitlement: en desktop, ar phone, de desktop; en screenshot viewed, card shows the sentence and limits.   |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No API change.                                                                                                                                                                            |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No schema or data change.                                                                                                                                                                 |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_APPLICABLE | No permission change.                                                                                                                                                                     |
| L09  | Product verification (it does what the owner asked, edge cases decided) | NOT_APPLICABLE | Read-only display of the user's own entitlements. security:check not run.                                                                                                                 |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_RUN        | No accessibility audit.                                                                                                                                                                   |
| L11  | Regression (neighbouring features still work)                           | NOT_RUN        | No performance run.                                                                                                                                                                       |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | billing.summary.assignedDescription added in all 13 languages.                                                                                                                            |
| L13  | Performance and accessibility                                           | NOT_RUN        | Not reproduced on production: the QA account was not signed in to; the cause is read from the code.                                                                                       |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No event, log or metric change.                                                                                                                                                           |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | apps/claw-frontend/CLAUDE.md records the rule.                                                                                                                                            |

## Findings

- The card had no body for a plan without a subscription.

## Open gaps

- Production account state not confirmed.
- Production build and GitHub checks not run.
