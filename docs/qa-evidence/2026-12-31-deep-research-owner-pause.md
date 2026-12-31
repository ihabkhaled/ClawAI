# QA evidence - deep-research-owner-pause

Batch: deep-research-owner-pause
Date: 2026-12-31
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                                                               |
| ---- | ----------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | vitest: research deep-research, tunable-settings and account-deletion 1262 passed; web components, hooks, lib, utilities, constants 19202 passed; new specs failed first (13 of 14 server, web suite unresolved) |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS    | `npm run typecheck` clean in research-service and frontend; eslint and oxlint on changed files with no error. Production build not run (GitHub CI)                                                               |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN | no running stack for this worktree; the routes ran through a real Nest HTTP app with a fake repository                                                                                                           |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN | no running stack; switch off and no job of the newer price rule exists                                                                                                                                           |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | no e2e spec covers deep research pause                                                                                                                                                                           |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS    | `deep-research-routes.spec.ts` 38 passed: owner only (404 for another user), RESEARCH_USE permission on the controller; only paid jobs with an accepted limit may pause (`deep-job-owner-pause.spec.ts`)         |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | no browser run                                                                                                                                                                                                   |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN | needs a running stack with the newer price rule on                                                                                                                                                               |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS    | brief section 3 and plan 3.1, 3.4: pause, resume, finish now, cancel; edge cases in `deep-job-owner-pause.spec.ts` (14 cases)                                                                                    |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS    | no amount changes: no extend call, price unchanged, cancel consumes, lapse settles once; limits are three registry settings; texts promise no refund                                                             |
| L11  | Regression (neighbouring features still work)                           | PASS    | PostgreSQL 16 throwaway: pause race 17, ledger 23, money outlives 12, fence 14 (1 skipped), newer rule 2, report money 18, retention 7, query plans 5, jobs 14; no migration drift                               |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS    | `npm run security:check` 7 PASS, 0 FAIL, 0 SKIPPED; 404 for strangers, strict bodies (400), parameterised SQL                                                                                                    |
| L13  | Performance and accessibility                                           | NOT_RUN | no load or screen reader run; buttons are labelled, the pausing line has role status                                                                                                                             |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | 13 locales for the card and setting texts, parity tests in the 19202; no native reader and no RTL view                                                                                                           |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN | docs are in the patch; nothing pushed, so no GitHub gate to read; `npm run knowledge:build` is for the landing commit                                                                                            |

## Findings

A test expected a settle cause the harness cannot send (no money service); it asserts the decision function instead.
The job page offered no Cancel for an owner-paused job; fixed.

## Open gaps

L03, L04, L05, L07, L08, L13, L15: whoever lands the patch or switches the pause on, before the switch.
