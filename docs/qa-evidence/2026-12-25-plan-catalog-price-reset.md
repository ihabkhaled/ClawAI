# QA evidence - plan-catalog-price-reset

Batch: plan-catalog-price-reset
Date: 2026-12-25
Commits: the commit that adds this file
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                   |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest, seeders + plans + deep-research allowance: 26 files passed, 2 skipped; 400 tests passed, 142 database tests skipped. The new spec fails without the fix (1 failed, 1 passed) and passes with it. Temporary config because Windows blocks SWC |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN        | prettier passed on both code files; type-aware lint and typecheck run in the commit hooks                                                                                                                                                            |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | a start-up seeder, no route                                                                                                                                                                                                                          |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no screen changed                                                                                                                                                                                                                                    |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | real migrations and the real seed.cjs on a throwaway PostgreSQL 16: the fault was reproduced, then two catalog version bumps kept the published price and quota                                                                                      |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no permission changed                                                                                                                                                                                                                                |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen changed                                                                                                                                                                                                                                    |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | after the release: save the term discounts of the plan unchanged and read its columns back                                                                                                                                                           |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | a price published by an admin survives a catalog version bump; a fresh database still seeds seven plans                                                                                                                                              |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | checkout and the pricing page read price versions, which the seeder never rewrote; no customer saw or paid a wrong price                                                                                                                             |
| L11  | Regression (neighbouring features still work)                           | PASS           | the seeder and plan specs in L01; a second seed run changes nothing                                                                                                                                                                                  |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN        | no input or route changed; security checks run in the push gates                                                                                                                                                                                     |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | one extra condition per plan at start-up                                                                                                                                                                                                             |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing text                                                                                                                                                                                                                                  |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | auth service CLAUDE.md updated; GitHub gates are read by the lead after the push                                                                                                                                                                     |

## Findings

- The plan catalog seeder treated a plan that admins had priced as an untouched old row, and wrote the catalog's price columns
  and quotas over it. It now leaves every plan with a monthly price version alone.

## Open gaps

- L08 and L15: lead, after the release. L02 and L12: proven by the hooks of this commit.

## Live check after the release (2026-12-25)

Read-only: the Team plan's monthly and yearly display columns still differ from its price versions on sale; every
other plan agrees, and the public pricing page shows the versions. The fix stops new overwrites only. L08 stays open
until an admin saves the plan's term discounts (or publishes a price).
