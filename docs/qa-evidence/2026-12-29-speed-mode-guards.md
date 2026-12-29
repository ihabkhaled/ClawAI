# QA evidence - speed-mode-guards

Batch: speed-mode-guards
Date: 2026-12-29
Commits: (fill in after committing)
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                    |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest speed-mode-router: 13 passed; routing.settings spec: 65 passed                                 |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | claw-routing-service tsc --noEmit clean; oxlint on changed files                                      |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no running stack was called                                                                           |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | not deployed                                                                                          |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec was run                                                                                   |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN        | candidates still come from the plan-filtered eligibility list; not walked with real accounts          |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen layout changed                                                                              |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | not walked on a deployed build                                                                        |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | unit tests: non-chat ids left out, ceiling drops dearer and keeps equal, providers alternate          |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Thorough capped at 75 USD per million output tokens by an admin setting; tunables:check OK            |
| L11  | Regression (neighbouring features still work)                           | PASS           | vitest src/modules/routing and tunable-settings: 94 files, 5522 tests passed                          |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | npm run security:check: 0 FAIL. No new entry point; the setting goes through the audited registry     |
| L13  | Performance and accessibility                                           | NOT_RUN        | one extra settings read per Thorough turn; no load measurement                                        |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | setting title, description, group and unit in 13 locales; registry-setting text tests run for routing |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | routing engine doc, service guide and settings doc updated; GitHub checks not read yet                |

## Findings

- Review of 855f705bb2: a non-chat or preview model could win a speed ranking, and Thorough had no price ceiling.

## Open gaps

- Not verified live. When every priced model is above the ceiling the turn is decided as AUTO, which the ceiling does not bind.
