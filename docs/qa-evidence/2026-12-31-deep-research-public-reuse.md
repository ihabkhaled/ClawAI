# QA evidence - deep-research-public-reuse

Batch: deep-research-public-reuse
Date: 2026-12-31
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                     |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | research-service `npx vitest run`: 5249+ tests passed, 127 skipped, 0 failed (new specs deep-reuse 31, deep-source-honesty 4); frontend `npx vitest run src/lib/i18n/__tests__`: 76 files, 4543 passed |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `npx tsc --noEmit` and `oxlint --type-aware` on changed files clean in research-service and frontend; research `npm run build` ran                                                                     |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no running stack; no new route                                                                                                                                                                         |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | no running stack; only admin setting text changes in the UI                                                                                                                                            |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec covers this path                                                                                                                                                                           |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN        | no role or plan check changes; admin settings page not opened                                                                                                                                          |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no layout change                                                                                                                                                                                       |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | the switch is off and there is no running stack                                                                                                                                                        |
| L09  | Product verification (it does what the owner asked, edge cases decided) | NOT_RUN        | reuse adds pages only; search skipping, single flight and the on-screen note are not built                                                                                                             |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_RUN        | no price changes; not walked against a ledger                                                                                                                                                          |
| L11  | Regression (neighbouring features still work)                           | PASS           | full research-service suite green; `prisma migrate deploy` on a throwaway Postgres 16 then `migrate diff` printed an empty migration                                                                   |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED; specs for two owners, excluded jobs, excluded pages, private addresses, forged labels                                                             |
| L13  | Performance and accessibility                                           | NOT_RUN        | not load tested                                                                                                                                                                                        |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | registry setting text guard: both keys and the group in 13 locales; RTL not viewed                                                                                                                     |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | docs written; knowledge:build and GitHub gates belong to the lander                                                                                                                                    |

## Findings

The admin text guard failed on the new keys until the group row and the file row were added; fixed. The first label change made a platform line longer than 600 characters; the security spec caught it and it is capped again.

## Open gaps

L03, L04, L05, L06, L08, L09, L10, L13, L15: the lander, before `research.deepReuse.enabled` is turned on.
