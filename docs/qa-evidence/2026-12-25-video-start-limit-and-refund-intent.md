# QA evidence - video-start-limit-and-refund-intent

Batch: video-start-limit-and-refund-intent (chat-service, image-service; follows video-lanes-and-story-refunds)
Date: 2026-12-25
Commits: this commit
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL.

Base: main at 10fb9cf85 plus the batches queued before this one, in a Linux container clone.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                    |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | chat video, director, settings and media-tool specs 518 passed, 3 opt-in skipped; image video-project 208 passed, 2 opt-in skipped; on PostgreSQL 3 chat and 2 image specs pass, and the 2 start specs fail on the previous repository (6 started where 1 is allowed) |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `tsc --noEmit` exit 0 for chat-service and image-service; lint runs in the commit hook                                                                                                                                                                                |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | Needs the deployed build                                                                                                                                                                                                                                              |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | No screen changes; the refusal codes shown by the card are unchanged                                                                                                                                                                                                  |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No e2e spec covers the video project                                                                                                                                                                                                                                  |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN        | Free and paid limits are covered by specs; no signed-in walk per plan                                                                                                                                                                                                 |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No screen change                                                                                                                                                                                                                                                      |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Production round after the release                                                                                                                                                                                                                                    |
| L09  | Product verification (it does what the owner asked, edge cases decided) | NOT_RUN        | No real director model                                                                                                                                                                                                                                                |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_RUN        | No live ledger                                                                                                                                                                                                                                                        |
| L11  | Regression (neighbouring features still work)                           | PASS           | The specs above; the previous chat repository claims, lists and saves on the new table shape with an OPEN row present (temporary spec, 1 passed)                                                                                                                      |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN        | Partly run: `npm run security:check` 3 PASS, 0 FAIL, 4 SKIPPED (osv-scanner and gh absent in the container). No new route; parallel abuse of Start is the PostgreSQL spec                                                                                             |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | One extra counted query per Start and one row per story                                                                                                                                                                                                               |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No text added                                                                                                                                                                                                                                                         |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Service guides updated; GitHub checks are read by the landing                                                                                                                                                                                                         |

## Findings

- A known open point about lost stories and the plan's money limit exists; its detail is kept internal.

## Open gaps

- L03 to L10 on production after the release.
