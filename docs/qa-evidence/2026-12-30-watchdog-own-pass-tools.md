# QA evidence - watchdog-own-pass-tools

Batch: watchdog-own-pass-tools
Date: 2026-12-30
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                        |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | watchdog vitest: 218 files passed in an isolated copy; node --test on scripts/watchdog and announce-own-work                                              |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit, oxlint on own-pass, alerting/http and response, and build: clean, in an isolated copy                                                       |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no running stack was used; the built CLI answered `refused malformed` without a database                                                                  |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no screen changed                                                                                                                                         |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | node --test on scripts/watchdog, announce-own-work, deploy and backup: 218 tests, 215 pass, 3 skipped, 0 fail; bash -n                                    |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | response.routes.spec.ts: POST response/blocks refuses signed-out, user and revoked sessions                                                               |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen changed                                                                                                                                         |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs the owner's keys and a deploy                                                                                                                       |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | labelled not hidden; deploy and backup send; forged, replayed, retired-key and wrong-door passes refused by test; hand block keeps every never-block rule |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, plan or public copy changed                                                                                                                     |
| L11  | Regression (neighbouring features still work)                           | PASS           | full watchdog vitest run: 217 files, 3539 tests; attack-confidence 17/17                                                                                  |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | security:check 7 PASS 0 FAIL; threats tested through routes and scripts                                                                                   |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | one small call per deploy and backup, capped at 30 s; no screen changed                                                                                   |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no translated text added; the kind `manual-block` shows as its raw name                                                                                   |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | docs, ADR and skill updated; knowledge:build and GitHub checks happen at landing                                                                          |

## Findings

- A shell-signed server pass was checked against the real verifier and accepted.
- No key was created outside throwaway test folders.
- The automatic blocker read an IPv4-mapped source (`::ffff:a.b.c.d`) as a different address, so a never-block or
  admin IPv4 rule did not cover it. It is now read as the IPv4 it carries, with a test.
- The deploy and backup windows were cut from 60 and 120 minutes to 30 each.

## Open gaps

- A pass sent through the admin route on production is not tried: it needs the owner's admin session.
- Server-edit evidence kinds (ssh sign-in, file change) are not on the allow-list, so they still alert.
- The standalone watchdog repository has the change (commit eb314b3, checked 2026-12-31).
