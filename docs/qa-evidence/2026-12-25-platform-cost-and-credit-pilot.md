# QA evidence - platform-cost-and-credit-pilot

Batch: platform-cost-and-credit-pilot
Date: 2026-12-25
Commits: 15de9b3cec
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | claw-auth-service vitest, modules credit, entitlements, quota, plans, system-settings, deep-research-allowance, admin-statistics: 164 files and 2173 tests passed, 7 files and 292 tests skipped there (opt-in database specs). Those that prove this batch were run alone on a throwaway PostgreSQL and Redis: `credit-switch-on-proof` 110, `credit-grant-roll` 10, `credit-bought-continuation` 16, `provider-cost` 3, all passed. Run with a temporary vitest config without SWC, which this PC blocks. |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `npm run typecheck` in claw-auth-service: 0 errors. Prettier and oxlint on the changed files. `npm run tunables:check`: OK, no new tunable constant. No build was run.                                                                                                                                                                                                                                                                                                                                      |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | Live: one cheap answer per test account left a finished usage row with a cost and no credit hold; `platform-cost` and `may-start` without a service token answered 401. Database rows in place of a log line.                                                                                                                                                                                                                                                                                               |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | The proof spec above over HTTP, on real PostgreSQL and Redis with all migrations applied, including `20261225030000_platform_cost_key`. 180 cases with charging off gave the same answers and rows as the code before this batch.                                                                                                                                                                                                                                                                           |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | Tests cover administrator, user with and without bought credit, pilot and non-pilot user, and the service token on both new routes. No plan or role permission changes.                                                                                                                                                                                                                                                                                                                                     |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No screen or layout.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | No pilot was started: charging is off and the pilot list is empty.                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| L09  | Product verification (it does what the owner asked, edge cases decided) | NOT_RUN        | No service calls the two new routes or sends a tool fee yet; waits for those callers.                                                                                                                                                                                                                                                                                                                                                                                                                       |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | A full-length answer with 2 searches is charged 41,000 micro-USD (before: 21,000); the monthly money limit and the credit grant keep their numbers.                                                                                                                                                                                                                                                                                                                                                         |
| L11  | Regression (neighbouring features still work)                           | PASS           | The existing tests of the touched folders pass, and the 180 case comparison with charging off shows no difference. Two proof cases that read files of other services were removed; the auth half stays tested.                                                                                                                                                                                                                                                                                              |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED. Tests: request ids are unique in the database under repeats, a known id with another user or amount is refused, unknown users, negative, fractional and oversized amounts are refused, a missing service token is refused, a bad pilot list value is refused, a hold that no longer fits is undone, also when the database or Redis fails in the middle.                                                                                               |
| L13  | Performance and accessibility                                           | NOT_RUN        | No load measurement. The normal credit hold gains one comparison of values it already has; turning charging off now also reads the pilot list from the 15 second cache.                                                                                                                                                                                                                                                                                                                                     |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No new user-facing text.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Threat model, plan allowances, auth service guide, requirements register and pilot runbook updated; `docs:refs` OK. GitHub gates are read after the push.                                                                                                                                                                                                                                                                                                                                                   |

## Findings

Fixed, each shown by a failing test first: a vendor tool fee was charged only up to a hold that did not include it; a
call settled between the wallet read and the hold could leave a hold that did not fit; a late settle of a hold taken on
bought credit could take the plan grant; fixed-price holds did not read the money limit for a user charged credit.

Found by a second, independent review and fixed the same way:

- With charging off, a fixed-price unit was refused at the money limit. On release day that would have cut off running
  Live and Highlight work. It is no longer refused.
- `may-start` refused a user with room left when the expected cost was guessed too high. The guess no longer refuses.
- A known request id with another amount or user was dropped silently. It now answers 409, and an unknown user 404.
- A tool fee was counted twice when the price was unknown at settlement.
- A tool fee sent with a fixed price was ignored. It is now refused.
- A retry that reused a hold which was then undone settled for free. It is now charged once.

Release day (charging off, empty pilot list): the committed code before this batch and this batch were run on the same
migrated database for 180 cases (5 kinds of account, 3 states of the limit, 12 kinds of call). Answers, usage rows,
ledger rows and wallets were byte for byte the same. The older code ran beside the new column without a fault.

Migration on a table of 2,000,000 rows: 0.47 seconds, with the table locked for that time.

## Open gaps

- L03, L08, L09: the lead, with the pilot after release and when the calling services use the new routes and field.
- L13: not measured.
- L15: the lead, after the push.
- Two Ollama cases that depended on files of other services were taken out of the proof spec; the auth half is tested.

## Live check after the release (2026-12-25)

Read-only: the migration is applied; charging has no setting row (off) and the pilot list is empty. The test accounts'
answers added no ledger row and held no credit; the wallet view reports metering off. The new code runs in the auth
container. From outside, the internal routes answer 404. Not seen: a recorded `platform-cost` row (no caller ran), and
the refusal at the limit.
