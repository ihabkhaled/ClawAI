# QA evidence - watchdog-admin-never-blocked

Batch: watchdog-admin-never-blocked
Date: 2026-12-30
Commits: c261ce2bb2
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                   |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | auth abuse-defense, anti-abuse and auth services: 521 passed; watchdog src/response: 129 passed; frontend watchdog components: 434 passed; attack-block.postgres.spec.ts: 4 passed on a throwaway PostgreSQL 16 with every migration |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | typecheck of auth, watchdog and frontend clean; oxlint type-aware on the changed files: no error; no image was built                                                                                                                 |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no running stack was used                                                                                                                                                                                                            |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | no running stack was used; the changed row is covered by component tests only                                                                                                                                                        |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | attack-block-journey.spec.ts drives the real sign-in, screening and block services over in-memory rows: 6 of 8 failed before the fix, 8 pass after; backup and datastore scripts: 83 node tests pass, 3 of them failed before        |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | administrator and super administrator pass on a blocked device, an ordinary user is refused; the undo route needs the service token; plan tiers play no part                                                                         |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | one text line and an existing button on more rows; not looked at in a browser                                                                                                                                                        |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs a running stack                                                                                                                                                                                                                |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | owner rule kept: every matching account and device is blocked, administrators exempt; an administrator's own ban survives an undo (PostgreSQL test)                                                                                  |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, plan or public copy changed                                                                                                                                                                                                |
| L11  | Regression (neighbouring features still work)                           | PASS           | sign-in, sign-up screening and abuse suites above; app module wiring spec passed earlier in this batch                                                                                                                               |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | security:check 7 PASS 0 FAIL 0 SKIPPED; wrong password never reaches the device check; account ids are not returned to the browser; the raw query is parameterised                                                                   |
| L13  | Performance and accessibility                                           | NOT_RUN        | the device-less check is one EXISTS query, run only when no device is sent; not measured on production-sized tables                                                                                                                  |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | all four changed or new texts in 13 locales; i18n parity tests passed; translations not read by native speakers                                                                                                                      |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | docs, two ADR updates, runbooks and two CLAUDE.md rules updated; knowledge:build and GitHub checks happen at landing                                                                                                                 |

## Findings

- Automatic blocking is on by default: no settings row means on, and production compose gives the watchdog the
  auth-service address and token. Read from code; the live switch was not looked at.
- Reading a volume through a container that has it was run on real Docker: numeric owners kept, exit 1 with no container.

## Open gaps

- The watchdog's new MongoDB queries ran only against fakes.
- The RabbitMQ rollback's direct write was tested with a fake Docker, not on a real broker volume.
- A made-up `device` object still passes the device check; the account ban does not depend on it.
- `claw-restore.sh` still uses a helper container for a volume restore, a manual disaster step that can raise an alert.
- The standalone watchdog repository is synced (checked 2026-12-31).
