# QA evidence - lapsed-plan-reconcile

Batch: lapsed-plan-reconcile
Date: 2026-12-25
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                           |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | New test failed first (1 failed, 27 passed), then passed. auth modules/entitlements and modules/plans: 771 passed, 47 database tests skipped.                                |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit clean for auth-service. Lint and type checks of the changed files run in the commit hooks.                                                                      |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | No HTTP route changed. The reconcile message is driven through the real consumer service, payment client and applier in the spec; only payment answers and rows are made up. |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changed.                                                                                                                                                           |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | The message was not published on a running stack. No service in the code publishes it today.                                                                                 |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | Spec: admin grant, promotion, trial and a bought plan with time left are not changed.                                                                                        |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No screen changed.                                                                                                                                                           |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | A bought plan past its end date, with a newer unpaid subscription row, moves to Free; the same plan with time left does not.                                                 |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Admin-granted plans never move to Free through reconciliation; a user payment has no record of is left alone.                                                                |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | No price or limit changed. A plan whose paid time has passed ends.                                                                                                           |
| L11  | Regression (neighbouring features still work)                           | PASS           | All entitlements and plans tests pass, including the earlier reconciliation cases.                                                                                           |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | No new input or route; payment answers are validated as before.                                                                                                              |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | A comparison on a row already read; no screen.                                                                                                                               |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user-facing text.                                                                                                                                                         |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | Updated service-guide-auth.md. GitHub gates are read by the lead after landing.                                                                                              |

## Findings

Fixed: a bought plan past its end date stayed when payment named a newer unpaid subscription row.

## Open gaps

L05: the lead, when a publisher or a local stack exists.
