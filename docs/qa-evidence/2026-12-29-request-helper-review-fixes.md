# QA evidence - request-helper-review-fixes

Batch: request-helper-review-fixes
Date: 2026-12-29
Commits: (fill in after committing)
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                            |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------- |
| Lane | What                                                                    | Status         | Evidence or reason                                                                            |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest chat-messages: 582 files, 9504 tests passed                                            |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | claw-chat-service tsc --noEmit clean; lint on changed files                                   |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no running stack was called                                                                   |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | not deployed                                                                                  |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec was run                                                                           |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN        | same for every plan; not walked with real accounts                                            |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen layout changed                                                                      |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | not walked on a deployed build                                                                |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | unit tests: typed words, end of prompt, one-line fields, planner stops at the budget          |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | a timed-out call is aborted, so no late answer is paid for                                    |
| L11  | Regression (neighbouring features still work)                           | PASS           | all chat-messages specs pass                                                                  |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | model text cannot add its own prompt lines; passwords redacted before the cut; security:check |
| L13  | Performance and accessibility                                           | NOT_RUN        | adds one small model call, bounded by the timeout setting; no load measurement                |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user text changed                                                                          |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | service guide updated; GitHub checks not read yet                                             |

## Findings

- Review: the helper got the composed prompt cut from its start, its reply could carry new lines into the system prompt, and a timed-out call ran on.

## Open gaps

- Not verified live.
