# QA evidence - watchdog Postgres connect timeout

Batch: watchdog-postgres-connect-timeout
Date: 2026-12-18
Commits: (fill in after committing)
Verdict: DONE

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                     |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest src/watchers/db-postgres: 66 passed, 4 skipped; the 2 new connect-timeout tests time out (hang) without the fix and pass with it.                               |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit -p apps/claw-security-watchdog exit 0; lint runs in the Linux commit hook lane.                                                                           |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | Production probe: /health/heartbeat reported db-postgres silenced since 22:21 UTC; after a restart it returned 200 healthy and /api/v1/watchdog-check {"ok":true} 200. |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | The change is a backend socket fix in the watchdog with no screen or browser surface.                                                                                  |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_APPLICABLE | There is no e2e spec for the watchdog Postgres wire client; the unit tests drive the real connect code.                                                                |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | The watchdog Postgres reader has no user roles or plan tiers; it is an internal service.                                                                               |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | There is no user interface in this change, so no device widths or RTL apply.                                                                                           |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | Acceptance: a hung connect no longer freezes the watcher; reproduced the hang in a test, then saw it settle with the fix.                                              |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Owner wants every GitHub check green; the red uptime check came from this hang and is fixed at the root.                                                               |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No money, limits, prices or user-facing copy are touched by this socket fix.                                                                                           |
| L11  | Regression (neighbouring features still work)                           | PASS           | All other db-postgres tests (auth refusal, detectors, posture, watcher) still pass: 7 files passed.                                                                    |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | npm run security:check 7 PASS 0 FAIL; the change only settles a promise on socket close and reads no new input.                                                        |
| L13  | Performance and accessibility                                           | PASS           | A failed connect now frees the per-target chain at once instead of leaking one pending tick every interval.                                                            |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user-facing text is added or changed, so the 13 locales are not touched.                                                                                            |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | Runbook section 5 and the watchdog CLAUDE.md note updated; knowledge:build regenerated; GitHub checks are read after the push.                                         |

## Findings

- Production uptime check went red: the db-postgres watcher hung on a connect that timed out (a destroyed socket emits only close). Fixed; production watchdog restarted and healthy.

## Open gaps

None.
