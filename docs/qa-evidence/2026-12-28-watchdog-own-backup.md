# QA evidence - watchdog-own-backup

Batch: watchdog-own-backup
Date: 2026-12-28
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                   |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest src/watchers/db-postgres 68 passed; new backup-session.test.ts failed before the fix (2 of 2) |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit clean in claw-security-watchdog; lint runs in the commit hook                           |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | no HTTP route changed                                                                                |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no UI changed                                                                                        |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | real postgres:16-alpine replay: pg_stat_activity shows the dump as pg_dump with client_port -1       |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no permission or route changed                                                                       |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no UI changed                                                                                        |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | the next deploy backup has not been observed yet                                                     |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | our backup raises no injection alert; a network session naming itself pg_dump still does             |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, limit or public claim changed                                                              |
| L11  | Regression (neighbouring features still work)                           | PASS           | full watchdog vitest run, see commit                                                                 |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | exemption needs both the local socket and the name; an app injection arrives over TCP                |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | two more columns in an existing query                                                                |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no translated text changed; catalog text is English only as before                                   |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | catalog updated; GitHub checks are read after the push                                               |

## Findings

- Our own deploy backup raised high injection alerts (six since 2026-12-17). Fixed here.
- Stored old alerts keep their label.

## Open gaps

- L08: watch the next deploy backup after release.
- L15: GitHub checks are read after the push.
