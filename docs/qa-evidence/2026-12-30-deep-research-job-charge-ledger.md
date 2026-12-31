# QA evidence - deep-research-job-charge-ledger

Batch: deep-research-job-charge-ledger
Date: 2026-12-30
Commits: the commit that adds this record
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                            |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Linux container, `vitest run`: research deep-research, search, governance and common suites, auth deep-research suites, and the database suites on throwaway Postgres one file at a time (ledger 13 of them); counts are in the handover note |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `tsc --noEmit` exit 0 for research and auth; type-aware oxlint on the changed files 0 warnings 0 errors; prettier applied; full build left to the pre-push gates                                                                              |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no running stack; no route changed                                                                                                                                                                                                            |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no web change                                                                                                                                                                                                                                 |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | the deep research e2e lane needs the full stack                                                                                                                                                                                               |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no route, permission or plan rule changed                                                                                                                                                                                                     |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | the change is server code only, no screen or layout                                                                                                                                                                                           |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | the ledger serves a price rule no image starts yet                                                                                                                                                                                            |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | two workers with 50 holds each stop at the cap; one call is held once; a rejected request is released; an unknown call is kept and not billed; `deep-job-ledger*.spec.ts`                                                                     |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | 8 guards removed one at a time, a spec failed each time; today's rules change in one place only, the rate-limited multi-request page                                                                                                          |
| L11  | Regression (neighbouring features still work)                           | PASS           | every older spec of the touched folders passes unchanged apart from one added wallet case                                                                                                                                                     |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | the one raw statement is a tagged template with bound values; no secret, route or dependency added; a refusal of the job's own cap never reaches a client; full `security:check` not run                                                      |
| L13  | Performance and accessibility                                           | NOT_RUN        | ledger jobs add two short transactions per paid call; not measured under load                                                                                                                                                                 |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing text                                                                                                                                                                                                                           |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | guides, workspace notes, threat model, context and change record updated; GitHub gates are read after the push                                                                                                                                |

## Findings

Plain page fetches, academic and free-source rounds and media are not held. No vendor offers a lookup of an unknown call.

## Open gaps

L03, L05, L08, L13 and L15.

## Open before any newer price rule is started

- The social round should hold only its own worst case, not all the money left.
- The generic-http search adapter books both requests when page 2 fails.
- Auth tests rerun at landing: 62 files, 1179 passed, 318 skipped (database). Research: 165 files, 2404 passed, 94 skipped.
