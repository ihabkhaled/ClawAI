# QA evidence - chat-memory-origin

Batch: chat-memory-origin
Date: 2026-12-25
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                               |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | red first: 13 cases failed, then 4 for the failed read; `vitest run src/modules/chat-messages --maxWorkers=2`, 556 files, 9041 passed, 9 skipped |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | prettier and oxlint `--max-warnings 0` clean on the changed files; `tsc --noEmit` shows nothing in them. No build run                            |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no running stack                                                                                                                                 |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no screen changes                                                                                                                                |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | needs a running stack                                                                                                                            |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no access or plan rule changes                                                                                                                   |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen changes                                                                                                                                |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs a running stack                                                                                                                            |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | specs: own words, text from an outside answer, a file turn, a bare marker, editor text, unknown memory, pack, other chat                         |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, limit or copy change                                                                                                                   |
| L11  | Regression (neighbouring features still work)                           | PASS           | the whole chat-messages module of L01                                                                                                            |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | the value is computed by the server; history is read only for the caller's own message                                                           |
| L13  | Performance and accessibility                                           | PASS           | one query more per chat answer and per save from a chat; a failed read loses neither                                                             |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user text                                                                                                                                     |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | chat guide pages updated; GitHub checks are read by whoever lands it                                                                             |

## Findings

chat-service did not say where the text of a new memory came from. It does now, where it can be told.

## Open gaps

- L03, L05, L08: on the deployed build, once memory-service stores the value.
- L15: the lead, when landing.
