# QA evidence - returning-plan-credit

Batch: returning-plan-credit
Date: 2026-12-25
Commits: the commit that adds this file
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                      |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | auth vitest `src/modules/credit plans entitlements`: 105 files, 1576 tests passed; 148 opt-in skipped.                                  |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `tsc --noEmit` in claw-auth-service: 0 errors; commit hooks passed.                                                                     |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | No running stack was used.                                                                                                              |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen change.                                                                                                                       |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | Real PostgreSQL and Redis: paid months spec and grant unit spec 37 passed; grant roll 10, bought credit 16, switch-on proof 110 passed. |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | Database spec moves users between free, starter and pro, by payment and by admin.                                                       |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No screen or layout.                                                                                                                    |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | No live account was used.                                                                                                               |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Each rule asked for by the owner of this code has a database test.                                                                      |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Spent credit stays spent; one allowance per month on a calendar plan.                                                                   |
| L11  | Regression (neighbouring features still work)                           | PASS           | Existing credit, plan and entitlement specs pass unchanged.                                                                             |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN        | No separate security scan; no new input, route or secret.                                                                               |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | No new query on a paid month; one ledger sum only when a zero grant gets credit.                                                        |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user text.                                                                                                                           |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Auth service guide updated; GitHub gates are read after the push.                                                                       |

## Findings

A calendar-month plan with credit could stay at zero until the next month. Fixed; the database tests failed first.

## Open gaps

- L03, L08: after release.
- L12: not run for this change.
- L15: after the push.
