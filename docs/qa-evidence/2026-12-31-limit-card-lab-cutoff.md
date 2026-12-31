# QA evidence - limit-card-lab-cutoff

Batch: limit-card-lab-cutoff
Date: 2026-12-31
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                     |
| ---- | ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | new test failed without the fix (1 failed, 8 passed); with it `vitest run compare-page orchestration use-surface-limit highlight deep-research-surfaces`: 101 files, 1289 tests passed |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN        | `tsc --noEmit` and oxlint passed on the frontend change; no `next build` was run                                                                                                       |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | web only, no request or response changes                                                                                                                                               |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | no running stack for the worktree; the screen position is not proven, jsdom has no layout                                                                                              |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no running stack                                                                                                                                                                       |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no permission or entitlement changes                                                                                                                                                   |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | no browser run; the fault was seen at 1366x900                                                                                                                                         |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs the running app                                                                                                                                                                  |
| L09  | Product verification (it does what the owner asked, edge cases decided) | NOT_RUN        | tests prove when the card is scrolled to; not seen on a screen                                                                                                                         |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, limit or wording change                                                                                                                                                      |
| L11  | Regression (neighbouring features still work)                           | PASS           | the 101 files above cover the labs, Compare, deep research surfaces and the other users of the scroll hook                                                                             |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED; no new input, route or markup from data                                                                                           |
| L13  | Performance and accessibility                                           | NOT_RUN        | focus on the named group is tested; no screen reader or keyboard run                                                                                                                   |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no new or changed text                                                                                                                                                                 |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | change record and layout doc are in the patch; knowledge build and GitHub gates run at landing                                                                                         |

## Findings

Live 1.365.0 at 1366x900: the card was cut off at the top in Consensus, Repair and Escalation. The cause, read from the code
and the measured positions, is the scroll happening while the run's loading block was still above the card. Compare has no
such block above its card and is unchanged.

## Open gaps

L02 (build), L04, L05, L07, L08, L09, L13, L15: whoever lands the patch; start with Consensus at 1366x900, scrolled to the
send button, with a refused send.
