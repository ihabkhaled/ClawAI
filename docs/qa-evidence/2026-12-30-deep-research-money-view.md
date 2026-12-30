# QA evidence - deep-research-money-view

Batch: deep-research-money-view
Date: 2026-12-30
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                    |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `npx vitest run deep-research i18n locale registry-setting public-dictionary marketing`: 212 files, 7166 tests passed |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN        | frontend typecheck and oxlint on changed files pass; production build not run (worktree)                              |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | no API or backend change                                                                                              |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | no server sends the money view, so no real screen can show it                                                         |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no spec run, no stack                                                                                                 |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN        | no role run; owner-only job reads are unchanged                                                                       |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | no browser run                                                                                                        |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs the server fields                                                                                               |
| L09  | Product verification (it does what the owner asked, edge cases decided) | NOT_RUN        | needs the server fields                                                                                               |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_RUN        | every amount shown is the server value (unit tests); no settled job exists to compare                                 |
| L11  | Regression (neighbouring features still work)                           | PASS           | same run as L01: all existing deep research and marketing tests pass                                                  |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | diff review: React text only, no new request, route or storage; no cost or margin field read                          |
| L13  | Performance and accessibility                                           | NOT_RUN        | no measurement; dl and aria-label used, no audit run                                                                  |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | 13 locale files typed against one type, typecheck and i18n tests pass; RTL not viewed                                 |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | doc and change record written; knowledge:build, hooks and GitHub not run (no commit)                                  |

## Findings

The first test run failed for a missing translation mock in the new spec; fixed. The public dictionary path list was regenerated.

## Open gaps

L02, L15: the lead at landing. L04 to L10, L13: when a server sends the money view.
