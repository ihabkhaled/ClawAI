# QA evidence - compare-lane-timeout-text

Batch: compare-lane-timeout-text
Date: 2026-12-25
Commits: the commit that adds this record
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                           |
| ---- | ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | red first (card test), then `npx vitest run compare parallel i18n` 105 files 4685/4685 (frontend) and `media-lane compare-lane lane- media-final media-tool` 15 files 253/253 (chat-service) |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `npx tsc --noEmit` in claw-frontend and claw-chat-service, no errors; lint and prettier by the commit hooks. Production build not run locally                                                |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | needs a real lane past its deadline                                                                                                                                                          |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS           | headless Chromium on `next dev`, faked /api/v1: a compare group with a timed-out lane storing the old Stop text shows the translated line, no Stop sentence; en, ar, de at 390 and 1440 px   |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no committed browser spec drives a lane timeout                                                                                                                                              |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | a message text; no permission or plan branch                                                                                                                                                 |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | only 390 and 1440 px portrait                                                                                                                                                                |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | a timed-out lane says it ran out of time, in the app language                                                                                                                                |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | rows stored before this change are covered too: the card ignores the stored text of any timeout lane. A real user Stop keeps its own text                                                    |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | no billing or hold path changed                                                                                                                                                              |
| L11  | Regression (neighbouring features still work)                           | PASS           | compare, parallel and media tests in L01                                                                                                                                                     |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | fixed strings, no new input or route                                                                                                                                                         |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | one line of text                                                                                                                                                                             |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | compare.timeoutNotice in 13 locales; en, ar, de checked                                                                                                                                      |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | service-guide-chat and frontend CLAUDE.md updated; GitHub gates are read by the lead after the push                                                                                          |

## Findings

- The stored server fallback stays English; an export of the thread shows it.

## Open gaps

- L03, L05, L07, L15 as above.
