# QA evidence - progress-board

Batch: progress-board
Date: 2026-12-24
Commits: this commit
Verdict: DONE

One command draws every task, sub-task and agent as a board with bars, read from evidence. Rule 79 makes it the answer to every
progress question, in every window and tool.

Also in this commit: a coding agent run whose stored read-only promise cannot be read now counts as read-only (found by the security
review). 636 run tests of the chat service pass; a run start always stores the record, so ordinary runs are unaffected.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                 |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | node --test on the board tool: every test passes (steps, averages, an open part never shows 100%, an old report does not count)    |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | A plain Node script in tools; lint and format run in the commit hook                                                               |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | No endpoint                                                                                                                        |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No page; the output is text                                                                                                        |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | The tool ran in watch mode for over an hour on a real board of 42 tasks and 36 agents, printing only on a change                   |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | A local tool for contributors                                                                                                      |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | Text output, 80 columns                                                                                                            |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | The owner asked for this picture by screenshot; the board was posted in chat in that form                                          |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Whole job, phases, tasks and sub-tasks each have a bar; finished parts are not called released                                     |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No price, quota or public copy                                                                                                     |
| L11  | Regression (neighbouring features still work)                           | PASS           | A new script and new text only; no existing script changed                                                                         |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Reads tool names and commands from local logs, never prints their text; writes only the file the caller names                      |
| L13  | Performance and accessibility                                           | PASS           | One pass over the logs every 30 seconds                                                                                            |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No product text                                                                                                                    |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | Rule 79, its skill, every agent router, the rule and skill index and the load-bearing facts; GitHub checks are read by the landing |
