# QA evidence - research-schema-parity

Batch: research-schema-parity
Date: 2026-12-30
Commits: the commit that adds this record
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                        |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | new spec failed on the old schema; Linux container `vitest run` deep-research + account-deletion: 56 files passed, 4 skipped, exit 0                                                      |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `tsc --noEmit` exit 0; oxlint of the new spec `--max-warnings 0`: 0 and 0; `prisma validate` and `generate` ok; full build in the pre-push gates                                          |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no running stack; the repository's `upsert` call was made against a migrated throwaway Postgres instead: first save wrote 1 job before, 3 after                                           |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no screen changed                                                                                                                                                                         |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | the deep research e2e lane needs the full stack; the change adds no runtime path                                                                                                          |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no route, permission or plan limit changed                                                                                                                                                |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | backend only                                                                                                                                                                              |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | not walked on a deployed build                                                                                                                                                            |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | `prisma migrate diff` from the migrated database to the schema is empty; a cleared money cap stays null; values an admin saved survive a later save                                       |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | the only number that changes is the first-save job count (1 to 3), the launch default the migration and `DEEP_JOB_DEFAULT_SETTINGS` already state; no price, cap or stored row changes    |
| L11  | Regression (neighbouring features still work)                           | PASS           | all deep-research and account-deletion specs pass; auth schema against its own migrations: diff empty                                                                                     |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | no route, input, dependency, workflow or raw SQL added; `gitleaks detect --no-git` over the changed files: no leaks; the full `npm run security:check` was not run (nothing else changed) |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | declarations of indexes that already exist; no query, DDL or screen changes                                                                                                               |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no string added                                                                                                                                                                           |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | service guide, change record and add-migration skill updated; GitHub gates are read after the push                                                                                        |

## Findings

The research schema disagreed with its own migrations. A generated migration would have dropped the three job search
indexes, reset two config defaults and failed on `DROP DEFAULT` of the generated `searchDocument` column. The client
also wrote the stale default (1 job at once) on a first admin save with no config row.

## Open gaps

L03, L05, L08 and L15: a running stack and the checks after the push. vitest does not start on the Windows development
machine (a native SWC load error), so the specs ran in a Linux container.
