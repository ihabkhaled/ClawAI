# QA evidence - highlight-scheduled-publish

Batch: highlight-scheduled-publish
Date: 2026-12-22
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | live-service full vitest 5402 passed, 263 skipped; youtube specs 403 passed, 5 skipped; shared-types 91 passed; frontend highlight, admin-policy and i18n 3649 passed (134 files) |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc exit 0 for live-service, shared-types and frontend; oxlint and prettier clean on changed files; tunables:check OK; architecture:check OK                                      |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no curl against a running stack before landing; routes are covered by specs on a fake Google and a fake database                                                                  |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | no browser session on the dialog; a real scheduled upload would publish on the owner channel                                                                                      |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec covers the publish dialog                                                                                                                                             |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no new route, permission or plan gate; both publish routes keep their guards and ownership checks                                                                                 |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | no device matrix; new fields reuse the dialog layout                                                                                                                              |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | owner walkthrough pending: start time, gap, edited time, rows showing Scheduled for                                                                                               |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | owner decisions of 2026-12-22 covered by specs: platform scheduler, 60 minute gap refused by the server, clips only, start plus gap with per-clip edit; TikTok is a later slice   |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | no money path touched; limits are policy settings; marketing copy says scheduling comes when uploading opens                                                                      |
| L11  | Regression (neighbouring features still work)                           | PASS           | publish now keeps its metadata and replay check (specs); full live-service suite green                                                                                            |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | npm run security:check 7 PASS 0 FAIL 0 SKIPPED; ownership checks unchanged; two independent review rounds, three early-publish blockers fixed with failing-first tests            |
| L13  | Performance and accessibility                                           | NOT_RUN        | no load or accessibility audit; one indexed column pair added                                                                                                                     |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | new strings in all 13 highlight locales and marketing content; i18n specs pass                                                                                                    |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | ADR-313, live CLAUDE.md, service guide, knowledge:build; knowledge:check 72 current; GitHub gates read after push                                                                 |

## Findings

Review found three ways a video could publish early or in a burst: Private then Public dropped the schedule; a resumed session kept a past time; two requests could take one minute. All fixed with tests. Open: a cancelled middle clip leaves a larger gap; rolling back would publish queued scheduled rows at once; times set in YouTube Studio are not seen.

## Open gaps

L03, L04, L05, L07, L08, L13: owner walkthrough after deploy with a schedule far enough ahead to delete in YouTube Studio; the lead records the result.
