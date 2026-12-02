# QA evidence - team-plan-daily-tokens

Batch: team-plan-daily-tokens
Date: 2026-12-02
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                         |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `npx vitest run prisma/seeders` in apps/claw-auth-service: 9 files, 75 tests passed, including the Team catalog spec now pinning 6,000,000 / 42,000,000 / 180,000,000.                     |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_APPLICABLE | Only a SQL migration, a JSON seed and a spec changed: no TypeScript logic to typecheck or build.                                                                                           |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | The migration SQL ran on the local auth database inside BEGIN ... ROLLBACK: `UPDATE 1`, and the row read back 6000000                                                                      | 42000000 | 180000000, then rolled back. |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changed; plan limits are read by existing pages.                                                                                                                                 |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_APPLICABLE | No UI flow changed.                                                                                                                                                                        |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN        | Only the Team plan row changes; no role or other plan was exercised. Production quotas were read read-only: free 1M, starter 2M, plus 3M, pro 4M, team 1.25M, scale 10M a day.             |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No screen changed.                                                                                                                                                                         |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Not walked as a Team user; Team plan users on production were not checked.                                                                                                                 |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Owner decision 2026-12-02 (raise Team above Pro, to 6M a day); weekly and monthly follow the 7x and 30x shape of every other plan so the daily number is not capped by a lower weekly one. |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Money checked: the monthly provider cost ceiling stays 12,500,000 micro-USD, read from production (team ceiling 12500000), so the plan cannot spend more even with a higher token pace.    |
| L11  | Regression (neighbouring features still work)                           | PASS           | The other seeder specs (credit allowance, payg allowance, description) pass in the same run.                                                                                               |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_APPLICABLE | No route, secret or input changed.                                                                                                                                                         |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | No runtime code changed.                                                                                                                                                                   |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user-facing string changed.                                                                                                                                                             |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Docs updated (docs/business/plan-allowances.md). The GitHub checks have not run yet.                                                                                                       |

## Findings

- Production had Free 1M, Starter 2M, Plus 3M, Pro 4M and Scale 10M tokens a day but Team 1.25M, below Free to Pro. Team now matches the ladder; its cost ceiling is unchanged.

## Open gaps

L06, L08 and L15: the lead checks a Team user after the deploy and reads the GitHub gates.
