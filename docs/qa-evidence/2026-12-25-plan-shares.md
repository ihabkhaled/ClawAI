# QA evidence - plan-shares

Batch: plan-shares
Date: 2026-12-25
Commits: the commit that adds this file
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                       |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | claw-auth-service vitest (credit entitlements quota plans system-settings deep-research admin-statistics prisma): 178 files and 2311 tests passed, 8 files and 299 tests skipped (opt-in database specs). After the last edits, plans and entitlement specs again: 58 files, 714 passed. |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `npm run typecheck` in claw-auth-service: 0 errors; shared-types build: 0 errors. Prettier, oxlint without errors on changed files, `tunables:check` OK.                                                                                                                                 |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | Live, own test accounts: entitlements, usage and credit answered 200 and name no money limit. Read-only database reads in place of a log line, see below.                                                                                                                                |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changes; the screens are another change.                                                                                                                                                                                                                                       |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | On real PostgreSQL and Redis containers: `plan-shares.postgres.spec.ts` 8 passed, grant roll and bought credit specs passed with it (33 at that run), `credit-switch-on-proof.postgres.spec.ts` 110 passed. `prisma migrate diff` after all migrations: empty.                           |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | Release-day spec covers every seeded plan with admin grant, migration, trial, monthly and yearly paid. Administrator gets no plan terms; the plan save route refuses a normal user.                                                                                                      |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No screen or layout.                                                                                                                                                                                                                                                                     |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | No live purchase; no payment was made.                                                                                                                                                                                                                                                   |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Owner points 1 to 13 of the plan shares specification have a test or are listed as not in this batch (email, screens).                                                                                                                                                                   |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Credit and limit of existing users are equal before and after the migration and after a month roll; no price, share or switch value changes.                                                                                                                                             |
| L11  | Regression (neighbouring features still work)                           | PASS           | Existing tests of the touched folders pass; fakes gained the new reads and fields, no assertion was removed except for a deleted unused method.                                                                                                                                          |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED. A version of another plan is ignored; shares above the price are refused by service and database; the money limit is not in the user entitlements answer.                                                                           |
| L13  | Performance and accessibility                                           | NOT_RUN        | No load measurement. The plan read now joins one row by primary key.                                                                                                                                                                                                                     |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No new screen text; the new error code has a plain English message.                                                                                                                                                                                                                      |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Requirements, plan allowances, billing threat model and auth service guide updated; `docs:refs` OK. GitHub gates are read after the push.                                                                                                                                                |

## Findings

Fixed: a move to a smaller plan inside a month gave the smaller plan's full credit again, although credit of that month
was already spent. Test: `credit-grant.service.spec.ts` and the database spec.

Independent money review (2026-12-25), four defects fixed, each with a test that failed first: a half-failed share save
left the plan and its versions apart; a share save could undo a price change made at the same moment; a running call's
cost could be taken from next month's credit after a move to a smaller plan; an assignment written by the old release
stayed without a version. The real migration ran on rows written by the previous release: credit and limits were equal.

Known limit: credit still follows calendar months, so one payment can give credit in two or three months, and paying again
after a lapse can give none until the next month. The owner decided to count from the payment day (REQ-PLAN-CREDIT-003).

## Open gaps

- L03, L08: the lead, after release.
- L13: not measured.
- L15: the lead, after the push.

## Live check after the release (2026-12-25)

Read-only: the migration is applied; every price version on sale carries its credit rate and monthly price, equal to
the plan's; no active assignment on a priced plan is without a version; each plan on sale has a token quota and a money
limit. Public pricing shows no limit. Not seen: a user at the money limit, a purchase.
