# QA evidence - chat-leftovers

Batch: chat-leftovers
Date: 2026-12-24
Commits: this commit
Verdict: PARTIAL

Three old chat problems that were still open: a password typed with a locked file, a wording change dropped without a word,
and a coding-agent run that ended silently at a restart.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                   |
| ---- | ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Linux copy of main plus this change: 5,603 tests passed in 96 files (file turns, runtime v2, shutdown, message service). Each new test fails when its fix is removed |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc clean, no new lint finding in the changed files, prettier clean                                                                                                  |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | After the deploy: one locked made-up file with its password in the message. Kept to one cheap call by the owner's cost limit                                         |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changed; existing reply texts are reused                                                                                                                   |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No committed end-to-end spec covers a restart or a locked upload                                                                                                     |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No route or permission changed                                                                                                                                       |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout changed                                                                                                                                                    |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Same live check as L03                                                                                                                                               |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Nothing the user asked for is dropped without a word; a wrong password still asks                                                                                    |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | No new model call; an interrupted run is not started again, so it is not billed twice                                                                                |
| L11  | Regression (neighbouring features still work)                           | PASS           | Whole file-turn matrix of routes, sources and operations                                                                                                             |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | The typed password is in no reply, stored row, log or error (tested); test passwords are made up. The gates run security:check                                       |
| L13  | Performance and accessibility                                           | PASS           | One Redis write at shutdown for each agent run still open                                                                                                            |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | The note already exists in every reply language. The interrupted notice is English, as before                                                                        |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | Chat service notes and guide. GitHub is read after the push                                                                                                          |

## Findings

- **Fixed in review:** a stop that falls inside the claim of an agent run also left it silent.

## Known limits

- A hard kill of the process still leaves a claimed agent run waiting for its time limit.
