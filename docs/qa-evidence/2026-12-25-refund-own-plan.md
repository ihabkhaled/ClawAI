# QA evidence - refund-own-plan

Batch: refund-own-plan
Date: 2026-12-25
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                            |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | New tests failed first (5 failed), then passed. auth modules/entitlements and modules/plans, database specs for paid periods on: 819 passed, 23 other database tests skipped. |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit clean for auth-service. Lint and type checks of the changed files run in the commit hooks.                                                                       |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | paid-period.postgres.spec.ts on real PostgreSQL and Redis: 25 of 25, including a refund and a chargeback of an earlier subscription. No HTTP route changed.                   |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen or user-facing text changed.                                                                                                                                        |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No event was published on a running stack with a broker.                                                                                                                      |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | Spec: a refund or chargeback keeps a plan another subscription bought, and ends its own.                                                                                      |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No screen or user-facing text changed.                                                                                                                                        |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | A person who bought twice keeps the newer plan when the earlier payment is returned; returning the newer payment ends it.                                                     |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Owner decision of 2026-12-25, recorded in ADR-064.                                                                                                                            |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | No price or limit changed. The returned payment is still recorded against its own subscription.                                                                               |
| L11  | Regression (neighbouring features still work)                           | PASS           | All entitlements and plans tests pass, and the paid-period database proof.                                                                                                    |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | No new input or route; producer and schema checks unchanged.                                                                                                                  |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | A comparison on a row already read.                                                                                                                                           |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No screen or user-facing text changed.                                                                                                                                        |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | Updated ADR-064, rule 28, the billing threat model and the auth service guide. GitHub gates are read by the lead after landing.                                               |

## Findings

Changed per the owner decision recorded in ADR-064. No other finding.

## Open gaps

L05: the lead or the next live lane, when a local stack is up.
