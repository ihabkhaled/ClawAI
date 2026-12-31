# QA evidence - agent-reading-fixes

Batch: agent-reading-fixes
Date: 2026-12-30
Commits: the commit that adds this file
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                  |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | chat-service runtime-v2, long-input, streamed and outside specs: 81 files, 981 passed; chokepoint specs: 224 passed |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `tsc --noEmit` clean in chat-service; lint and typecheck run again by the commit hooks; build left to CI            |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no live stack with a model key and no paid calls in this batch                                                      |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no web screen changes                                                                                               |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec drives a coding run                                                                                     |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | a full token window refuses every part before any hold (`runtime-v2-stop.chokepoint.spec.ts`)                       |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | server only                                                                                                         |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs a live server and a client that sends `outsideReading`                                                        |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | unstored notes leave the file cut; a half tool input is an empty one: each has a test                               |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | parts are admitted on the token window and reported in run usage; a cut streamed reply is still settled             |
| L11  | Regression (neighbouring features still work)                           | PASS           | suites in L01; other surfaces pass no surface or signal to the reader, so their calls are unchanged                 |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | closes three findings of the review of b134788bd6; no new route or input                                            |
| L13  | Performance and accessibility                                           | NOT_RUN        | no live measurement                                                                                                 |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing text added                                                                                           |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | ADR-337, ADR-345 and the chat guide updated; GitHub checks read after the push                                      |

## Findings

1. Medium, fixed: a streamed Anthropic reply cut inside a tool input threw, so the paid call was not settled.
2. Medium, fixed: notes that could not be stored were still used by the first turn.
3. Medium, fixed: the outside file parts skipped the per-call token quota, ignored Stop in flight, wrote no run usage.
4. Medium, open: web chat reads long files through the same reader and checks the token window only at the send
   (`admitIfLabCall` skips `CHAT`), so its parts can also pass the window. Paid credit is still held for every part.

5. Medium, fixed: a tool call cut by `max_tokens` could run with an empty input. The reply keeps its usage, the call is
   not read, and the agent loop refuses any call of a cut turn (`runtime-v2-loop.repair.spec.ts`, a one-operation,
   one-target tool; chat-messages suite 9665 passed).

## Open gaps

- L03, L05, L08: never run against a live server.
