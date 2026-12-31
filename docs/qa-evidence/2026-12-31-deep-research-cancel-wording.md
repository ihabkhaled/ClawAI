# QA evidence - deep-research-cancel-wording

Batch: deep-research-cancel-wording
Date: 2026-12-31
Commits: (fill in after committing)
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                             |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | frontend vitest "deep-research pricing-stage public-launch-page deep-chat compare orchestration pricing-credit i18n": 169 files, 5652 tests passed; auth vitest "pricing-stage auth.settings": 2 files, 77 tests passed        |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN        | tsc --noEmit passed in frontend and auth and oxlint passed on the changed frontend files; auth oxlint does not load in the worktree (plugin registered twice) and no build was run                                             |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no running stack in the worktree                                                                                                                                                                                               |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | no running stack in the worktree                                                                                                                                                                                               |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no running stack                                                                                                                                                                                                               |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | words only; the route stays public and read only, no entitlement changes                                                                                                                                                       |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | no browser run; the paid start boxes got taller and rely on the dialog scrolling                                                                                                                                               |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs the running app                                                                                                                                                                                                          |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | DECISIONS.md cancel and threshold answers checked against the sentences; switch off shows the one today sentence (deep-research-price-rules.test.tsx)                                                                          |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | read against settlementOf (research), isLowCoverage and priceDeepResearchJob (auth): cancel after a search is CONSUME, at or under the success share everything returns, options above the full-price share pay the full price |
| L11  | Regression (neighbouring features still work)                           | PASS           | the 169 frontend files above include compare, orchestration and chat deep research                                                                                                                                             |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN        | the public answer gains one policy share, no margin, cost or user data; security:check left to the landing run                                                                                                                 |
| L13  | Performance and accessibility                                           | NOT_RUN        | no browser run                                                                                                                                                                                                                 |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | three new keys and one changed key in 13 locales; placeholder and no-digit test in deep-research-price-rules.test.tsx; not read by native speakers                                                                             |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | docs written in the same patch; knowledge:build and GitHub gates run at landing                                                                                                                                                |

## Findings

The chat cancel box before the price switch keeps its older, longer words. The buy card still says the unused part of a
budget is refunded; the plan cards still describe included jobs. Both are true today and belong to the switch release.

## Open gaps

L02 (auth lint, build), L03, L04, L05, L07, L08, L12, L13, L15: whoever lands the patch.
