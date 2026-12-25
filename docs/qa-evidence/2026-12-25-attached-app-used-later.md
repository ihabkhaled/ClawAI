# QA evidence - attached-app-used-later

Batch: attached-app-used-later
Date: 2026-12-25
Commits: this commit
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                           |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | chat attached-app, file-turn and media specs: 74 files, 5651 passed; 13 new cases                            |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | lint and typecheck by the commit hook                                                                        |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | No running stack here                                                                                        |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changed                                                                                            |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No end-to-end spec covers attached apps                                                                      |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | The rule reads only the message and the attached app                                                         |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No screen changed                                                                                            |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | After deployment                                                                                             |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | A picture the user will take to the app later is made by our maker; 'draw it in Canva' still goes to the app |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No price, limit or text shown to users changed                                                               |
| L11  | Regression (neighbouring features still work)                           | PASS           | The earlier attached-app cases all pass                                                                      |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Fixed patterns on one message; no new input or permission                                                    |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | Two fixed patterns on one message                                                                            |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | Cases in en, ar, de, fr, es                                                                                  |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Docs done; GitHub checks are read after the push                                                             |

## Findings

'Draw a banner I can post in Canva later' handed the picture to the Canva app.

## Open gaps

L03, L08, L15: after the deployment. The sentences are made up; other wordings may still reach the app.
