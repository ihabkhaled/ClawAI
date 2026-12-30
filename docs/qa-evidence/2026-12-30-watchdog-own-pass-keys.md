# QA evidence - watchdog-own-pass-keys

Batch: watchdog-own-pass-keys
Date: 2026-12-30
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                  |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | watchdog vitest src/own-pass and alerting/http: 14 files, 313 tests; vitest related on public-keys.ts: 7 files, 64 tests; isolated clone                                                                                                                            |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | typecheck, oxlint on src/own-pass and build clean in the isolated clone                                                                                                                                                                                             |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | built host-submit-cli: passes signed with each of the four keys answer `refused not-allowed-here` (signature accepted, admin-only actor); a throwaway key answers `refused bad-signature`; `x.y` answers `refused malformed`. The admin route itself needs a deploy |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no screen changed                                                                                                                                                                                                                                                   |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | node --test on scripts/watchdog, announce-own-work and watchdog-admin-route-only: 22 tests, 22 pass                                                                                                                                                                 |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | own-pass.routes.spec.ts in the run above; no route or role changed                                                                                                                                                                                                  |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen changed                                                                                                                                                                                                                                                   |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs a deploy and the owner admin session                                                                                                                                                                                                                          |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | four PC actors and the server `deploy` key listed; the server key was made on 2026-12-30                                                                                                                                                                            |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, plan or public copy changed                                                                                                                                                                                                                               |
| L11  | Regression (neighbouring features still work)                           | PASS           | related watchdog tests above; verifier code unchanged                                                                                                                                                                                                               |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | security:check 7 PASS, 0 FAIL; a new test refuses a private key in the list or one key under two actors; forged key refused at the built entry point                                                                                                                |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | a constant list of four keys; no screen                                                                                                                                                                                                                             |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing text                                                                                                                                                                                                                                                 |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | runbook, service guide and ADR-332 updated; hooks and GitHub checks happen at landing                                                                                                                                                                               |

## Findings

- The key list was empty, so every pass was refused. That is the production cause for the PC actors.
- The deploy log line "no readable key on this machine" was a second cause. The server key now exists (owner approved) and
  its public half is listed.
- The runbook's `mkdir -p` could leave `/etc/claw` closed to the deploy user under a strict umask; it now sets 0755.
- Production watchdog logs of the last 720 h hold no own-pass line.

- Server proof (read from the GitHub `Release` run 52817128103, deploy of `a2b4c1fc59`, 2026-12-30): pre-release backup
  `accepted for database, 30 minutes`, deploy `accepted for container,database, 30 minutes`, post-release backup
  `accepted for database, 30 minutes`; no refusal. The run before it (52804268870) showed `refused bad-signature` until
  the new watchdog container was up, as the runbook says.

## Open gaps

- No pass submitted through the admin route on production.
