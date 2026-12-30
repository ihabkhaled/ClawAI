# QA evidence - ask-the-user-before-pressing-a-send-butt

Batch: ask-the-user-before-pressing-a-send-butt
Date: 2026-12-30
Commits: the commit that adds this record
Verdict: PARTIAL

Review finding (MEDIUM): the exemption for an Arabic "send button" let a reply planning to press it pass the
confirmation gate. Only a report of having fixed or changed that button is exempt now.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                           |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | chat-service vitest runtime-v2: 72 files, 911 tests passed                                                   |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | chat-service typecheck clean; oxlint type-aware with max-warnings 0 on the changed files; build by the hooks |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | not deployed yet; no paid run made                                                                           |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no screen changed                                                                                            |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec drives a coding run                                                                              |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no route, permission or plan limit changed                                                                   |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen changed                                                                                            |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs a real long run                                                                                        |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | pressing the send button keeps the question; a finished fix of it goes on                                    |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | no more model calls than before; a refused go-on turn is still one billed call                               |
| L11  | Regression (neighbouring features still work)                           | PASS           | all runtime-v2 specs pass                                                                                    |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | specs send both bypass sentences and expect no further model call                                            |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | linear string checks on one reply                                                                            |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no translated text added; English and Arabic only                                                            |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | guides updated; GitHub checks are read after the push                                                        |

## Open gaps

- The word list can still miss a risk; the read allow-list is what stops a change in the continued turn.
