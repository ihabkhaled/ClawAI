# QA evidence - agent-outside-reading

Batch: agent-outside-reading
Date: 2026-12-30
Commits: the commit that adds this file
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                             |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | chat-service chat-messages, tunable-settings and infrastructure: 611 files, 10003 passed, 13 skipped; agent-service runtime-protocol: 9 passed |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `tsc --noEmit` clean in chat-service and agent-service; lint and typecheck run again by the commit hooks; build left to CI                     |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no live stack with a model key and no paid calls in this batch                                                                                 |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no web screen changes                                                                                                                          |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec drives a coding run                                                                                                                |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no new route, permission or plan gate; the run start keeps its guard                                                                           |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | server only                                                                                                                                    |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs the server live and the extension release that sends the field                                                                           |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | links only for read-only runs, large files in parts, later changes ask: each has a test; ADR-345                                               |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_RUN        | part-reading calls are billed like other calls, but their place in the run totals was not checked                                              |
| L11  | Regression (neighbouring features still work)                           | PASS           | suites in L01; without `outsideReading` the start body and the run are unchanged                                                               |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check` 7 PASS; fetched text is marked as outside text and later changes ask (`runtime-v2-loop.outside-reading.spec.ts`)      |
| L13  | Performance and accessibility                                           | NOT_RUN        | no live measurement                                                                                                                            |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing text added                                                                                                                      |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | ADR-345, chat and agent guides updated; GitHub checks read after the push                                                                      |

## Findings

1. No defect found by the suites.

## Open gaps

- L03, L05, L08: never run against a live server.
- L10: run totals for part-reading calls not checked.
- How zero-retention treats a downloaded linked video or the stored notes is unproven.
