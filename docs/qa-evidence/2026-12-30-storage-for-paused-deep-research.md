# QA evidence - storage-for-paused-deep-research

Batch: storage-for-paused-deep-research
Date: 2026-12-30
Commits: the commit that adds this record
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                  |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Linux container, `vitest run`: research deep-research + account-deletion 795 passed, 49 skipped; auth allowance, settings, plans, users, prisma 1226 passed, 203 skipped; Postgres suites on throwaway databases 44 (research) and 9 (auth) passed; setting-text guards 1400 passed |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `run-ts7.mjs --noEmit` exit 0 for both services and for the two frontend text files; prettier clean; lint and full build left to the pre-push gates                                                                                                                                 |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | no route or runtime branch changed                                                                                                                                                                                                                                                  |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | the admin settings page gains six entries; no running stack                                                                                                                                                                                                                         |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | the deep research e2e lane needs the full stack                                                                                                                                                                                                                                     |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no route or permission added; the six settings use the registry admin permission; nothing reads the new plan columns                                                                                                                                                                |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | backend only                                                                                                                                                                                                                                                                        |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | not walked on a deployed build                                                                                                                                                                                                                                                      |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | rehearsal script, 33 checks on throwaway Postgres: old rows unchanged, seeder keeps edited values and a 0, custom plans follow their monthly count                                                                                                                                  |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | no price, charge, refund or limit changes; report days are admin settings that nothing reads yet; every new money column is NULL or 0 on existing rows and CHECK refuses negative values                                                                                            |
| L11  | Regression (neighbouring features still work)                           | PASS           | previous Prisma clients read the migrated rows, before and after the rollback files; `migrate diff` to each schema is empty; rollback guard and migrations-present tests 11 passed                                                                                                  |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | no route, input, dependency or workflow added; raw SQL only in migrations, two hand-run rollback files and a test that needs an empty database; internal cost column documented as never answered to a customer                                                                     |
| L13  | Performance and accessibility                                           | PASS           | `research-job-query-plans.postgres.spec.ts` on 10,000 jobs: 5 passed, no sequential scan on list, claim or sweep; one index walk in the claim recorded in the service guide                                                                                                         |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | six setting titles and descriptions in 13 locales; `registry-setting-text-guard.test.ts` in the 1400 passed                                                                                                                                                                         |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | guides, workspace notes, runbook, context and change record updated; GitHub gates are read after the push                                                                                                                                                                           |

## Findings

Four sweeps of `research_jobs` read the whole table at 10,000 jobs; indexes fixed them. The claim's priority query walks
past ended jobs through an index and needs a query change.

## Open gaps

L04, L05, L08 and L15: a running stack and the checks after the push. vitest does not start on the Windows development machine
(a native SWC load error), so the specs ran in a Linux container. Full `npm run security:check` not run.
