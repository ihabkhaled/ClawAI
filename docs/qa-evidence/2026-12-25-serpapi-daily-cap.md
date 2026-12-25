# QA evidence - serpapi-daily-cap

Batch: serpapi-daily-cap
Date: 2026-12-25
Commits: the one commit adding this record, branch serp-quota
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                          |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `npx vitest run src/modules` in research-service: 296 files, 4001 passed, 42 skipped; frontend research-warning and registry-setting: 8 files, 1454 passed. |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `npx tsc --noEmit` in research-service printed nothing; lint and build run by the commit hooks of this commit.                                              |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | A real search spends the quota, which is at 0 today. No local stack was started for this slice; closes after the deploy.                                    |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | The settings screen row for the new key was not opened. No local stack was started for this slice; closes after the deploy.                                 |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No end-to-end spec was run. No local stack was started for this slice; closes after the deploy.                                                             |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No route or permission changed; the setting is edited on the existing admin-only settings surface.                                                          |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout changed, only one more registry setting row and one warning pattern.                                                                              |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Owner acceptance (quota lasts the month) can only be read after a month of use; closes after the deploy.                                                    |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Cap proven by search-execution-serpapi-cap.spec.ts: a spent day skips the SerpAPI row without a call and the other provider answers.                        |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | serpapi-daily-budget.service.spec.ts: default 8 a day, 31 days = 248, inside the 250 of the Free plan; connection tests are stated as not counted.          |
| L11  | Regression (neighbouring features still work)                           | PASS           | Same research-service module run as L01, 0 failed.                                                                                                          |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN        | `npm run security:check` was not run in this clone; CI runs the scanners on push.                                                                           |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | One bounded Redis write per SerpAPI call; no UI interaction added.                                                                                          |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | Title and description added in 13 locales in registry-setting-text/research.ts; registry-setting tests pass.                                                |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Service guide updated in this commit; GitHub gates are read only after the lead pushes.                                                                     |

## Findings

Six SerpAPI rows each spent one call on every search, so about 40 searches emptied the month. Five were switched off in production settings; this adds the daily ceiling that settings lacked.

## Open gaps

L03, L04, L05, L08: the lead, after the deploy and once the quota resets. L12, L15: CI and the lead on push.
