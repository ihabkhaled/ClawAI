# QA evidence - limit-card-in-view

Batch: limit-card-in-view
Date: 2026-12-31
Commits: (fill in after committing)
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                              |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | two new tests failed first (2 failed, 53 passed), then `vitest run compare-page orchestration use-surface-limit highlight deep-research-surfaces`: 101 files, 1288 tests passed |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN        | `tsc --noEmit` passed and oxlint reported nothing on the changed frontend files; no `next build` was run                                                                        |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | web only, no request or response changes                                                                                                                                        |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | no running stack for the worktree; the scroll position itself is not proven, jsdom has no layout                                                                                |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no running stack                                                                                                                                                                |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no permission or entitlement changes; only where an existing card is shown                                                                                                      |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | no browser run; the fault was seen at 1366x900                                                                                                                                  |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs the running app                                                                                                                                                           |
| L09  | Product verification (it does what the owner asked, edge cases decided) | NOT_RUN        | tests prove the card is scrolled to and focused without animation; not seen on a screen                                                                                         |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, limit or wording change                                                                                                                                               |
| L11  | Regression (neighbouring features still work)                           | PASS           | the 101 files above include the other user of the scroll hook (highlight connections), the labs and deep research surfaces                                                      |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED; no new input, route or markup from data                                                                                    |
| L13  | Performance and accessibility                                           | NOT_RUN        | named focusable group and no animation are tested; no screen reader or keyboard run                                                                                             |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no new or changed text; the group name reuses the card title key                                                                                                                |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | change record and layout doc are in the patch; knowledge build and GitHub gates run at landing                                                                                  |

## Findings

Compare and the nine labs share the fault and are fixed. A thread was judged unaffected from the code only: a send pins the
list to its bottom edge, and an empty thread draws the card at the top.

## Open gaps

L02 (build), L04, L05, L07, L08, L09, L13, L15: whoever lands the patch; start with Compare and one lab at 1366x900.
