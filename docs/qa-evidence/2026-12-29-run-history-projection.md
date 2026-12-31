# QA evidence - run-history-projection

Batch: run-history-projection
Date: 2026-12-29
Commits: (fill in after committing)
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                 |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest transcript-projection and chat-messages.service specs: 179 passed           |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | claw-chat-service tsc --noEmit clean; oxlint on changed files                      |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no running stack was called                                                        |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | not deployed                                                                       |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec was run                                                                |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | same thread ownership check as before; only the returned shape changes             |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen layout changed                                                           |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | no old thread was reopened on a deployed build                                     |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | unit tests: typed words shown, long value and web rows unchanged, tool rows marked |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, limit or claim changes                                                   |
| L11  | Regression (neighbouring features still work)                           | PASS           | chat-messages.service specs pass                                                   |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | security:check 0 FAIL; no new input; shows the user only their own words           |
| L13  | Performance and accessibility                                           | NOT_RUN        | one pure map per page; not measured                                                |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user text added                                                                 |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | service guide updated; GitHub checks not read yet                                  |

## Findings

- A reopened run showed the composed prompt as the user's message and raw tool JSON as turns.

## Open gaps

- The web transcript still shows the marked tool rows. Not verified live.
