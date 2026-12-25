# QA evidence - attached-app-refused

Batch: attached-app-refused
Date: 2026-12-25
Commits: this commit
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                 |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | chat attached-app, file-turn and media specs: 5596 passed; 15 new cases red before |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | chat tsc; lint by the commit hook                                                  |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | No running stack here                                                              |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changed                                                                  |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No end-to-end spec covers attached apps                                            |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | The rule reads only the message and the attached app                               |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No screen changed                                                                  |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | After deployment                                                                   |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | A refused app keeps our maker; a negation about something else still uses the app  |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No price, limit or text shown to users changed                                     |
| L11  | Regression (neighbouring features still work)                           | PASS           | The earlier attached-app cases all pass                                            |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Fixed patterns, end-anchored to one clause; no new input or permission             |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | Two fixed patterns on one message                                                  |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | Cases in en, de, es, fr, pt, it, ru, ar, fa, zh, ja, hi, th                        |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Docs done; GitHub checks are read after the push                                   |

## Findings

A negation was read only next to the cue word, so "don't draw it in Canva" and "with no Canva" counted as a request.

## Open gaps

L03, L08, L15: the lead, after the deployment. Other wordings of a refusal may still reach the app; the
sentences are made up, not from real users. "I can post it in Canva later" still hands the work to the app.
