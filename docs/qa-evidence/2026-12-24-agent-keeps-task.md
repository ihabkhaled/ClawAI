# QA evidence - agent-keeps-task

Batch: agent-keeps-task
Date: 2026-12-24
Commits: this commit
Verdict: PARTIAL

A coding-agent run forgot the user's task, and what it had read, after about 9 tool calls.
Most of the code was written by the ClawAI coding agent itself (Claude Sonnet 5.5) and reviewed before landing.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                            |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Linux copy of main plus this change: chat 14,308 passed and 9 skipped in 651 files; web settings-text guard. New: 100 tool rows through the real gateway, assembler and composer keep the task, once and first; the loop is asserted to hand the task id over |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc clean, 0 lint errors and no new warning in the changed files, prettier clean                                                                                                                                                                              |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | After the deploy: one agent run of more than 15 tool calls on production. Before the fix two runs there answered "the conversation has no request in it" after 10 calls                                                                                       |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | The new setting appears by itself on the existing settings page; not opened yet                                                                                                                                                                               |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No committed end-to-end spec drives a long agent run                                                                                                                                                                                                          |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No route or permission changed                                                                                                                                                                                                                                |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout changed                                                                                                                                                                                                                                             |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Same live run as L03                                                                                                                                                                                                                                          |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Owner, 2026-12-24: the ClawAI agent does the work and each of its failures is fixed. A pinned message of another thread is refused; a missing one does not break the turn                                                                                     |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | A step may carry up to 60 rows instead of 20, still inside the unchanged token budget of a step, so a step can cost more while a run needs fewer. The number is an admin setting (20 to 200)                                                                  |
| L11  | Regression (neighbouring features still work)                           | PASS           | Whole chat suite. Without a pinned message the gateway returns the same rows as before (tested)                                                                                                                                                               |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | The pinned row is accepted only from the thread of the request (tested). security:check 3 PASS, 0 FAIL, 4 SKIPPED here; CI runs those                                                                                                                         |
| L13  | Performance and accessibility                                           | PASS           | At most one extra read by id per step, only when the task left the window                                                                                                                                                                                     |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | Setting title, description and unit in 13 languages; the guard compares them with the server text                                                                                                                                                             |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | ADR-325 amendment, chat service guide, chat and web service notes. GitHub is read after the push                                                                                                                                                              |

## Findings

- **Fixed:** the task was pinned, then lost, because the gateway read the newest rows again.
- **Fixed:** when a step had to be shortened, a long task was cut to make room for tool records.

## Known limits

- A run longer than the window still forgets its oldest tool results; its own notes and the task stay.
