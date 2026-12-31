# QA evidence - broken-tool-call-repaired

Batch: broken-tool-call-repaired
Date: 2026-12-30
Commits: the commit that adds this record
Verdict: PARTIAL

A tool call written as text with one wrong bracket was shown to the user as the final answer and ended the run. A reply
that opens as a tool request and does not parse now goes to the repair turn.

| Lane | What                                                                    | Status         | Evidence or reason                                                                  |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | chat-service vitest runtime-v2 and chat settings specs passed                       |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | chat-service typecheck clean; lint by the commit hooks; build by the push hooks     |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | not deployed yet; no paid run made                                                  |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no screen changed                                                                   |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec drives a coding run                                                     |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no route, permission or plan limit changed                                          |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen changed                                                                   |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs a real run                                                                    |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | the broken patch call is repaired; prose that starts with a brace is still answered |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | one more paid repair turn in place of a dead run; repair count unchanged            |
| L11  | Regression (neighbouring features still work)                           | PASS           | all runtime-v2 specs pass                                                           |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | security:check 7 PASS 0 FAIL; nothing is executed from the broken text              |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | one anchored pattern on one reply                                                   |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no translated text                                                                  |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | chat guide updated; GitHub checks are read after the push                           |
