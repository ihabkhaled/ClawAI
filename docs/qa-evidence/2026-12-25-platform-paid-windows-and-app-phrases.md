# QA evidence - platform-paid-windows-and-app-phrases

Batch: platform-paid-windows-and-app-phrases
Date: 2026-12-25
Commits: this commit
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                 |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | auth quota, entitlements, credit; live token and access; chat file-turn and media  |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | auth, live and chat: tsc and oxlint on the changed files                           |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | No running stack here                                                              |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changed                                                                  |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | Parallel job holds on real PostgreSQL and Redis (17 tests), red before the fix     |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | A Free job keeps its windows, also after a move to a paid plan                     |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No screen changed                                                                  |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | After deployment                                                                   |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | In and ask forms go to the app; style and about forms keep our maker, 13 languages |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Platform-paid calls stop at the day window whatever credit was bought              |
| L11  | Regression (neighbouring features still work)                           | PASS           | The specs of the three services listed in L01                                      |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Parallel holds cannot run past the window; fixed patterns, no new input            |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | Constant word lists                                                                |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | One hand-over and one keep sentence per language                                   |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Docs done; GitHub checks are read after the push                                   |

## Findings

A Free job's hold lifted the day window, and a plan change mid-job lifted the windows.

## Open gaps

L03, L08, L15: the lead, after the deployment. The sentences are made up, not from real users.
