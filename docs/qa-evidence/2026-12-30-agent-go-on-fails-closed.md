# QA evidence - agent-go-on-fails-closed

Batch: agent-go-on-fails-closed
Date: 2026-12-30
Commits: the commit that adds this record
Verdict: PARTIAL

Two MEDIUM security findings on the run-until-done change. The reply to "shall I continue?" was gated by a word list
over the end of the model's prose, so a change could be made without the user. A corrected reply asking to confirm
could be pushed on. Now only a listed read goes on by itself, the word list reads the whole reply, and a corrected
question is returned as it is.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                              |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | chat-service vitest runtime-v2: 72 files, 909 tests passed                                                      |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | chat-service typecheck clean; oxlint type-aware with max-warnings 0 on the changed files; build by the hooks    |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | not deployed yet; no paid run made                                                                              |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no screen changed                                                                                               |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec drives a coding run                                                                                 |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no route, permission or plan limit changed                                                                      |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen changed                                                                                               |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs a real long run                                                                                           |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | a write, delete or push keeps the question; a read goes on; a corrected confirm question is returned            |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | no more model calls than before; a refused go-on turn is still one billed call                                  |
| L11  | Regression (neighbouring features still work)                           | PASS           | all runtime-v2 specs pass                                                                                       |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | security:check 7 PASS 0 FAIL; specs send delete, create, push and shell calls after "continue?" and all refused |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | linear string checks on one reply                                                                               |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no translated text added; English and Arabic only                                                               |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | guides updated; GitHub checks are read after the push                                                           |

## Open gaps

- The read gate covers the continued turn. Later turns of the run are approved by the client's permission mode.
- A word such as "send button" now keeps the question for the user; chosen over missing a real send.
