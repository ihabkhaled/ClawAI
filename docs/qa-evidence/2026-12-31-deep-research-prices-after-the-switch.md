# QA evidence - deep-research-prices-after-the-switch

Batch: deep-research-prices-after-the-switch
Date: 2026-12-31
Commits: (fill in after committing)
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                        |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | NOT_RUN        | L01EVIDENCE                                                                                               |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN        | L02EVIDENCE                                                                                               |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no running stack in the worktree                                                                          |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | no running stack in the worktree                                                                          |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no running stack                                                                                          |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | words only; no entitlement changes, the route stays public and read only                                  |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | no browser run                                                                                            |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs the running app                                                                                     |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | amounts and trial line come from settings; unpriced options are not promised                              |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | "paid plan" matches startRefusalOf (default and trial refused); the range is the one affordableLimit uses |
| L11  | Regression (neighbouring features still work)                           | NOT_RUN        | L11EVIDENCE                                                                                               |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN        | the public answer gains only advertised prices, no margin, cost or user data                              |
| L13  | Performance and accessibility                                           | NOT_RUN        | no browser run                                                                                            |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | three new strings in 13 locales, placeholder test; not read by native speakers                            |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | docs in the same patch; knowledge:build and GitHub gates run at landing                                   |

## Findings

Marketing checklist (rule 66): no new page or route; the existing Deep research page changed. Footer, sitemap, video and
screenshots are unchanged. No lawyer read the terms wording.

## Open gaps

L02 build, L03, L04, L05, L07, L08, L12, L13, L15: whoever lands the patch.
