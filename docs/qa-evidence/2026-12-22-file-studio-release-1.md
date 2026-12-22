# QA evidence - file-studio-release-1

Batch: file-studio-release-1
Date: 2026-12-22
Commits: d85f17885
Verdict: PARTIAL

First of two releases (expand, then use): auth-service and file-generation-service learn enum values that the next
release writes, and the deployer learns to start a new worker first. Nothing here is visible to users.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                      |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | In a clean copy of 62f781ff1 plus this change: file-generation 268 passed (22 files); auth entitlements, quota, plans and statistics 950 passed (89 files); deploy guards 74 passed, 1 skipped in Linux |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | prisma generate and typecheck of both services exit 0; prettier and strict lint clean; image build left to the deployment                                                                               |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | No request reaches new behaviour in this release; health and migrations are checked on production after the deployment                                                                                  |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No user interface change                                                                                                                                                                                |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | tools/**tests**/deploy-prod-rollback-e2e.sh: 62 passed, 0 failed with fake Docker; 65 passed, 0 failed with real Docker and compose 5.3.1                                                               |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No route, role or plan number changes; the unit test proves that the Usage page has no new row                                                                                                          |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No user interface change                                                                                                                                                                                |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_APPLICABLE | Nothing for a user to do                                                                                                                                                                                |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Purpose proven on real PostgreSQL with the real clients (scripts/qa/rollback-sql-proof.mjs in the feature branch): release 1, release 2 with rows, back to release 1 with no SQL, every row is read     |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | No plan number or price changes; FILE_TRANSFORM is reserved by nothing in this release                                                                                                                  |
| L11  | Regression (neighbouring features still work)                           | PASS           | The 10 existing file formats are accepted and the 12 new ones refused as before (file-studio-rows.spec.ts, 29 tests)                                                                                    |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | No new input or route; the deployer only prints the name of a rollback file and never runs it; the push hooks scan for secrets                                                                          |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | One column with a constant default (no table rewrite) and enum values; no user interface change                                                                                                         |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No new text                                                                                                                                                                                             |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Docs updated in this change; GitHub checks and the deployment are read after the push                                                                                                                   |

## Findings

- A Prisma client refuses a whole query when one row holds an enum value it does not know. Shipping value and rows
  together would leave auth-service unable to read any plan after an automatic rollback.
- After a rollback, a file of the next release downloads under its own name and is never rebuilt or overwritten.

## Open gaps

- L03, L15: read on production and GitHub after the push.
