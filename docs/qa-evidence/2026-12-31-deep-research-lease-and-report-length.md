# QA evidence - deep-research-lease-and-report-length

Batch: deep-research-lease-and-report-length
Date: 2026-12-31
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                     |
| ---- | ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest research-service (deep-research, deep-report, tunable-settings, app): 1428 passed, 157 skipped; chat-service (deep research client, services, managers): 1039 passed, 1 skipped; shared-types 241 passed. New lease tests (7) and report tests (2) failed first without the fix |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `tsc --noEmit` clean in research-service and chat-service; oxlint on changed files exit 0; shared-types built. Service images not built (GitHub CI)                                                                                                                                    |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no running stack for this worktree; the chat client was tested over real HTTP against a small local server                                                                                                                                                                             |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | no screen changes                                                                                                                                                                                                                                                                      |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e run: it needs a running stack                                                                                                                                                                                                                                                   |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no route, role or plan check changes                                                                                                                                                                                                                                                   |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen changes                                                                                                                                                                                                                                                                      |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs a running stack and a paid planner model                                                                                                                                                                                                                                         |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | the three reports were checked first: 1 real, 2 real only when chat reads a report back, 3 is the decided pause rule, pinned by a test in `deep-job-owner-pause.spec.ts`                                                                                                               |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | no amount, refund rule or sales switch changes; fewer duplicate paid calls; the pause ends settled once                                                                                                                                                                                |
| L11  | Regression (neighbouring features still work)                           | PASS           | PostgreSQL 16 throwaway: job repository 15, pause race 17, charge ledger 23, report funding 19, all passed                                                                                                                                                                             |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED; the read-back stays size-capped; body limits unchanged                                                                                                                                                                            |
| L13  | Performance and accessibility                                           | NOT_RUN        | no load run; one small conditional update before each planning call                                                                                                                                                                                                                    |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing text changes                                                                                                                                                                                                                                                            |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | docs are in the patch; nothing pushed, so no GitHub gate to read                                                                                                                                                                                                                       |

## Findings

The lease test shows the second worker taking the job during planning without the fix. The added-languages option had the
same gap; fixed with it. The write-back byte limit was already right (`body-parser.utility.spec.ts`).

## Open gaps

L03, L05, L08, L13, L15: whoever lands the patch, on a running stack.
