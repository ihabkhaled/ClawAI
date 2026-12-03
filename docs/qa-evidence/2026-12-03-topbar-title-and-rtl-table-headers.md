# QA evidence - topbar-title-and-rtl-table-headers

Batch: topbar-title-and-rtl-table-headers
Date: 2026-12-03
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                               |
| ---- | ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Failing first (5 failed of 10; 18 physical-class lines listed), then fixed. `vitest related` on the changed files: 50 files, 362 passed. ui, layout, smart-router, runtime-progress, routing, workspace, research and tour specs: 67 files, 430 passed                           |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN        | `eslint --max-warnings 0` on the changed files exit 0. `typecheck --incremental false` reported 2 errors, both in `utilities/__tests__/research-warning.utility.test.ts` (another session's unfinished edit), none in this batch. `next build` is the lead's gate                |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | Frontend classes only; no API or service code changed                                                                                                                                                                                                                            |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS           | Headless Chromium on `https://claw.local` with throw-away accounts (removed: `cleanup users=2`). 844x390 Arabic bar and More panel screenshots in the session scratchpad `tbfix/shots/`; currency, language and tour menus opened from inside More by keyboard (63, 13, 1 items) |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | `tests/e2e/topbar-title-table-rtl.spec.ts`: failed 6 of 6 on the old code, 6 passed after                                                                                                                                                                                        |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | An administrator and an ordinary user were both measured; no gate changed                                                                                                                                                                                                        |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | PASS           | en and ar (RTL) at 390x844, 844x390 (touch and mouse), 932x430, 768x1024, 1024x768, 1264x720, 1280x720, 1440x900: bar overflow 0, no control outside the screen, no sideways page scroll                                                                                         |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | The two production findings re-walked in the browser: title readable at 844x390; Arabic headers on the same side as their cells                                                                                                                                                  |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Inline threshold is 60rem of bar content, not 64rem, so a 1280px laptop keeps its inline controls; every control is inline or in More at every size                                                                                                                              |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No money, limit or copy changed                                                                                                                                                                                                                                                  |
| L11  | Regression (neighbouring features still work)                           | NOT_RUN        | Only the specs of L01; the full frontend suite is the lead's gate on the shared tree                                                                                                                                                                                             |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Class names, one test id and tests only: no input, request, permission or HTML sink changed. `npm run security:check` is the lead's run                                                                                                                                          |
| L13  | Performance and accessibility                                           | PASS           | Keyboard: Enter opens More, Tab reaches all 5 controls, each has an accessible name, Escape returns focus to More. No new script. axe was not re-run                                                                                                                             |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | No new string. Arabic measured in the browser; logical classes mirror for every RTL language                                                                                                                                                                                     |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | `apps/claw-frontend/CLAUDE.md`, `docs/05-frontend/mixed-direction-text.md`, `docs/09-testing/e2e-testing-guide.md` and the earlier release record updated; nothing committed or pushed                                                                                           |

## Findings

Page title width at 844x390 on a touch phone (bar 844px), before and after:

| Account, page          | en before          | en after | ar before | ar after |
| ---------------------- | ------------------ | -------- | --------- | -------- |
| user, Files            | 0 of 39            | 39       | 18 of 43  | 43       |
| admin, Highlight admin | seen on production | 191      | 13 of 132 | 132      |

- Narrowest after, any size: en admin 133 of 191 at 768x1024 (ellipsis, as before this change); with every control
  inline, en admin 171 of 191 at the 1264x720 edge.
- Table headers computed `left` while cells computed `start`; now equal in en and ar. 18 lines in 12 files had
  physical classes.
- Still open, not changed: `components/layout/user-menu.tsx` uses `truncate`, which wraps on touch, so a long user
  name takes two lines in the bar. `truncate-fixed` would keep it on one.

## Open gaps

- L02, L11: the lead's typecheck, build and full suite once the other sessions' edits are complete.
- L15: the lead commits, pushes and reads the GitHub gates; re-check on production after deploy.
