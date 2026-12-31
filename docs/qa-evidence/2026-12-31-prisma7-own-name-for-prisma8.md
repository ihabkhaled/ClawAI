# QA evidence - prisma7-own-name-for-prisma8

Batch: prisma7-own-name-for-prisma8
Date: 2026-12-31
Commits: pull request 438
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                        |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `node --test` on the new guard and the 5 related tool suites: 80 tests, 80 pass                                                                                                                                                                                                           |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `prisma7 generate`: 19 of 19 clients; typecheck of auth, live, memory, research: exit 0; shared build: exit 0; the other workspaces run in CI                                                                                                                                             |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no request path changed; the services were not started against a full stack                                                                                                                                                                                                               |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no user interface change                                                                                                                                                                                                                                                                  |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | production image of claw-auth-service built and its real entrypoint run against an empty throwaway PostgreSQL 16: 102 of 102 migrations finished, `db seed` completed, admin row created, then it stopped at configuration validation because no Redis, RabbitMQ or JWT values were given |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no HTTP, screen, role or text change: only the CLI name, a config file name and one schema spelling                                                                                                                                                                                       |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no user interface change                                                                                                                                                                                                                                                                  |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_APPLICABLE | no user-facing behaviour                                                                                                                                                                                                                                                                  |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | the owner asked that the code fits Prisma 8: phase 1 of the official guide is done, `npm run prisma8:check` reports 18 of 19 schemas readable and names the one blocker; ADR-360 says what is left                                                                                        |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no price, limit or claim changed                                                                                                                                                                                                                                                          |
| L11  | Regression (neighbouring features still work)                           | PASS           | `prisma7 migrate deploy` on empty databases: 19 of 19 services apply (live-service lost the connection to the container once, P1001, and passed on the retry); memory-service old to new schema diff: "This is an empty migration"; no migration.sql changed                              |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED; OSV-Scanner read 1598 packages and printed "no known vulnerability"; the deepmerge-ts allowlist entry (last day 2026-12-31) is removed, the lockfile holds 8.0.2                                                                     |
| L13  | Performance and accessibility                                           | PASS           | production modules of chat-service: 394 MB before and after; with Prisma 8 at the root it was 1048 MB                                                                                                                                                                                     |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing text                                                                                                                                                                                                                                                                       |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | ADR-360, migration guide, stack context, runbooks, skills and rules updated in the same commit; the GitHub checks are read on pull request 438                                                                                                                                            |

## Findings

- Prisma 8 at the workspace root reaches every production image through the optional peer of `@prisma/client` 7. Found by
  installing the production tree of chat-service, fixed by not installing it.
- A first bulk rename also touched comments in three applied `migration.sql` files, which would have changed their
  checksums. Found by reading the diff and restored before the commit.
- chat, memory, payment, threads and workspace schemas already differ from what their migrations build (index names,
  some defaults). This change does not add to it and does not fix it.

## Open gaps

- L03: the first deploy exercises the services on the full stack; watch `[entrypoint] migrations applied` per service.
- The move to the Prisma 8 client itself (phases 2 to 5) is not part of this batch.
