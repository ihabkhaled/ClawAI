# QA evidence - a stopped answer is published as cancelled, not completed

Batch: worktree closure review (the `agent/chat-bugs` worktree's one genuine finding)
Date: 2026-12-13
Commits: see the commit that carries this record
Verdict: PARTIAL

Scope: `message.completed` hard-coded `finalStatus: 'completed'`, so a reply the user pressed Stop on was published as a completed one. routing-service's router education stores that field (`router-education.manager.ts:61`), so every stopped answer taught the router that the model had answered well. The event now reports `cancelled` when the answer's `finishReason` is `cancelled`; an explicit outcome override (a failure) still wins. `executionSuccess` is unchanged, and no billing, stream or fallback path was touched.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                          |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `answer-record.characterization.spec.ts` 43 tests pass, including the 2 new cases; `chat-messages.service.spec.ts` 147 pass |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `npm run typecheck` in claw-chat-service exits 0; the commit hook linted both changed files with no warnings                |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | the branch is reached only by pressing Stop mid-stream, which curl cannot do; covered by the two unit cases instead         |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | the change is in a published event, not in anything rendered; the UI reads the stream, not `message.completed`              |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | the two new cases are committed specs and were run                                                                          |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no route, permission or plan gate changed                                                                                   |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no UI change                                                                                                                |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | a user sees no difference; only the stored router-education row changes                                                     |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | a stopped answer must not count as a good answer; the override case is pinned so a failure still reports `failed`           |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | no money path touched: the hold, its settlement and the release are decided elsewhere and were not read or changed          |
| L11  | Regression (neighbouring features still work)                           | PASS           | the whole `answer-record` characterization suite and the 147-test service suite pass unchanged                              |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_APPLICABLE | one enum-like string in an internal event; no input, secret or authorization code                                           |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | one comparison added to an event builder                                                                                    |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | `finalStatus` is an internal value, never shown to a user                                                                   |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | no doc stated the old behaviour; the comment at the fix names why it matters                                                |

## Findings

- Only routing-service reads `finalStatus` today (`router-education.manager.ts`, `routing-education.repository.ts`). Rows written before this change still hold `completed` for stopped answers; they are not backfilled.

## Open gaps

- Whether an empty stopped reply also reaches the "no visible final answer" substitution was not checked; it is unrelated to this field.
