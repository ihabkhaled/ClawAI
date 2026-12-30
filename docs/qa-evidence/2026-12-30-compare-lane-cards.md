# QA evidence - compare-lane-cards

Batch: compare-lane-cards
Date: 2026-12-30
Commits: the commit that adds this record
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                            |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest: chat/stream, lane-live-text, compare-judge-ranking, compare-result-card*, use-stream-replay-gap: 7 files 47 passed; 4 new cases failed before the fix |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | claw-frontend tsc --noEmit exit 0, oxlint and prettier on changed files clean; build left to CI                                                               |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | web only, no API change                                                                                                                                       |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | no running stack and no paid model call was allowed                                                                                                           |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no existing e2e spec covers the live lane card                                                                                                                |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no route, permission or plan gate changed                                                                                                                     |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | names now wrap; not looked at in a browser                                                                                                                    |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs a deployed build                                                                                                                                        |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | an unknown cost draws no line; a known estimate is kept; model names are whole                                                                                |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | display only; no charge or limit changed                                                                                                                      |
| L11  | Regression (neighbouring features still work)                           | PASS           | the specs in L01 pass                                                                                                                                         |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN        | no new input or route; npm run security:check runs when the patch is committed                                                                                |
| L13  | Performance and accessibility                                           | NOT_RUN        | not measured                                                                                                                                                  |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no string added or changed                                                                                                                                    |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | chat guide updated; hooks and GitHub checks run when the patch is committed                                                                                   |

## Findings

Fixed: "Cost unavailable" on a lane whose usage has no price; lane card and judge ranking cut long model names; an
unfinished code block in one lane swallowed the next lane in the single bubble.

## Open gaps

L04, L07, L08: on a deployed build. L12, L15: at commit and push.
