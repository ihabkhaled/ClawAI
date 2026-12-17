# QA evidence - dr-contracts

Batch: dr-contracts
Date: 2026-12-17
Commits: the commit that adds this file on branch slice/dr-contracts
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                                                                                                                                                            |
| ---- | ----------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | `vitest run src/modules/deep-research` in research-service: 6 files, 93 tests passed. `deep-research-contracts.spec.ts` in shared-types: passed. One earlier run lost one file to a native library load error (impit) while other jobs ran; it loaded on the next run                                         |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS    | `tsc --noEmit` clean in claw-research-service, shared-types, shared-entitlements after `affected:shared-build` and `prisma generate`; the type-aware lint cannot start on this Windows PC (Smart App Control), so lint ran inside the real commit hook in a Linux container                                   |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN | this slice changed shared types, a Prisma schema, two additive migrations, one spec fixture and docs; no route or service code changed                                                                                                                                                                        |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN | this slice changed shared types, a Prisma schema, two additive migrations, one spec fixture and docs; no screen changed                                                                                                                                                                                       |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | this slice changed shared types, a Prisma schema, two additive migrations, one spec fixture and docs; nothing a browser can reach changed                                                                                                                                                                     |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN | this slice changed shared types, a Prisma schema, two additive migrations, one spec fixture and docs; no permission or plan check changed                                                                                                                                                                     |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | this slice changed shared types, a Prisma schema, two additive migrations, one spec fixture and docs; no screen changed                                                                                                                                                                                       |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN | this slice changed shared types, a Prisma schema, two additive migrations, one spec fixture and docs; no user behaviour changed                                                                                                                                                                               |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS    | Columns and types compared field by field with ADR plan items (paid job, providers as data, source catalogue); every later slice builds on them                                                                                                                                                               |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_RUN | this slice changed shared types, a Prisma schema, two additive migrations, one spec fixture and docs; no money path changed; the wallet surface moves to the slice that charges it, because the surface guard refuses one with no producer                                                                    |
| L11  | Regression (neighbouring features still work)                           | PASS    | Throwaway PostgreSQL 16 container, made-up rows: all old migrations applied, one old provider row (key blob, version 3, priority 7, config) and one old job inserted, then both new migrations applied. The provider row came back with every old value unchanged and purpose SEARCH; the job kept its status |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS    | Reviewed: no secret column added, templates are documented as never holding a key, the events carry ids and counters only. No entry point changed                                                                                                                                                             |
| L13  | Performance and accessibility                                           | NOT_RUN | this slice changed shared types, a Prisma schema, two additive migrations, one spec fixture and docs; index use is measured in the slice that adds the list query; a typo search matched through the trigram operator in the throwaway database                                                               |
| L14  | i18n (13 locales, RTL)                                                  | NOT_RUN | this slice changed shared types, a Prisma schema, two additive migrations, one spec fixture and docs; no user text changed                                                                                                                                                                                    |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS    | `docs/04-backend/service-guide-research.md`, `context/package-boundaries.md` updated; GitHub checks are read on the pull request                                                                                                                                                                              |

## Findings

1. First version of the migration failed on the throwaway database: PostgreSQL cannot build a generated column from columns
   added in the same ALTER TABLE, and Prisma left the first statements applied. Fixed: the column is added in its own
   statement and the whole migration is one transaction.
2. `prisma migrate dev` proposes to drop the generated column default and three GIN indexes (Prisma cannot express them).
   Written down in the service guide.

## Open gaps

L03 to L08, L10, L13 and L14 are closed by the slices that use these shapes (allowance, admission, provider templates, jobs page).
