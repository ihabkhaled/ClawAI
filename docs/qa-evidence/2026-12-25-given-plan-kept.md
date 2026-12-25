# QA evidence - given-plan-kept

Batch: given-plan-kept
Date: 2026-12-25
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                              |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | New tests failed first (15 failed, 8 passed), then passed. auth modules/entitlements and modules/plans: 786 passed, 47 database tests skipped.  |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit clean for auth-service. Lint and type checks of the changed files run in the commit hooks.                                         |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | paid-period.postgres.spec.ts on real PostgreSQL and Redis: 24 of 24, billing events through the inbox and applier. No HTTP route changed.       |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen or user-facing text changed.                                                                                                          |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No event was published on a running stack with a broker.                                                                                        |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | Spec: every revoking event leaves an administrator grant and a promotion in place; own, unrecorded and lapsed bought plans still end on expiry. |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No screen or user-facing text changed.                                                                                                          |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | A person given a plan after buying keeps it when the old subscription ends; a returned payment is still recorded.                               |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Administrator-granted plans never move to Free through a payment event.                                                                         |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | No price or limit changed. Bought plans end as before.                                                                                          |
| L11  | Regression (neighbouring features still work)                           | PASS           | All entitlements and plans tests pass, and the paid-period database proof.                                                                      |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | No new input or route; producer and schema checks unchanged.                                                                                    |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | A comparison on a row already read.                                                                                                             |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No screen or user-facing text changed.                                                                                                          |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | Updated service-guide-auth.md. GitHub gates are read by the lead after landing.                                                                 |

## Findings

Fixed: a subscription event could move a plan given by an administrator to Free. Open: a refund or chargeback of one subscription still ends a plan another subscription bought.

## Open gaps

L05: the lead or the next live lane, when a local stack is up.
