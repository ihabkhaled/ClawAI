# QA evidence - video-lanes-and-story-refunds

Batch: Compare lanes get their own video project; a video story that comes to nothing through our fault is not charged, within an hourly limit, with a retried refund
Date: 2026-12-25
Commits: the commit that adds this record
Verdict: PARTIAL

Snapshot tested: Linux clone, origin/main 086ee9869 plus the r2b pack plus this one.

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                                                                                       |
| ---- | ----------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | `video-director-money.spec.ts` through the real chat, Compare and video managers, 34 pass; the new cases failed on the earlier code. Related chat, image and frontend specs pass. The per-user lock was run against a throwaway Postgres |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS    | typecheck, lint and `npm run build` exit 0 for chat, image and frontend                                                                                                                                                                  |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN | Needs the deployed build: lane projects, `job-refund` from chat                                                                                                                                                                          |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS    | Mock API, production build: two Compare lanes, two prices, two Starts, one refused for credit; one lane refused without a card; en and ar at 390 and 1440 px, no sideways scroll                                                         |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | No e2e spec covers video projects in Compare                                                                                                                                                                                             |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN | A Free account's two lanes (one monthly video) were not walked                                                                                                                                                                           |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | Only 390 and 1440 px, en and ar                                                                                                                                                                                                          |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN | Needs the deployed build                                                                                                                                                                                                                 |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS    | Own ids, project, price and Start per lane; a refused lane leaves the other; safety refusals stay charged like chat; past the limit the reply says it was charged                                                                        |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_RUN | No paid call and no real ledger; the refund route was faked                                                                                                                                                                              |
| L11  | Regression (neighbouring features still work)                           | NOT_RUN | Related specs of the changed files only, numbers in the report; full suites are CI's                                                                                                                                                     |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS    | `security:check` 0 FAIL, skipped tools named in the report; refund and lookup are service-token only and name the user's own records                                                                                                     |
| L13  | Performance and accessibility                                           | NOT_RUN | Not measured                                                                                                                                                                                                                             |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | Three reply lines added in all 13 chat locales; not proofread by native speakers                                                                                                                                                         |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN | Chat and image guides updated; nothing pushed, so no GitHub run exists                                                                                                                                                                   |

## Findings

1. Two Compare lanes of one send shared one project key, so the second lane paid for a plan that was thrown away.
2. Normal chat charges a refused answer (usage is settled), so a declined or content-refused story stays charged.
3. A failed refund is retried and left on record; lost stories have an hourly limit per user.
4. A create that timed out could be followed by a single clip for the same request; it no longer is.
5. The video card showed a general error for a refused Start; it now shows the server's reason (no credit, price expired).
6. Two Compare lanes stayed side by side at 390 px and the video card was unreadable; they now stack.
7. Known open points exist on the cost and limit side; see the internal report.

## Open gaps

L03 to L08, L10, L13, L15: whoever lands the release, after the deploy. Test data: nothing was created on any live system.
