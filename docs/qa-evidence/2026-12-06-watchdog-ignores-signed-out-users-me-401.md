# QA evidence - watchdog-ignores-signed-out-users-me-401

Batch: watchdog-ignores-signed-out-users-me-401
Date: 2026-12-06
Commits: (this push)
Verdict: PARTIAL

Found on production right after the log watcher began reading nginx logs: "Unauthorized admin-route access attempt: POST /api/v1/users/me/heartbeat -> 401".
`/api/v1/users` is an admin prefix, but `/users/me/...` belongs to every signed-in user, so a signed-out browser raises it all day.
`WATCHDOG_ADMIN_ROUTE_EXEMPT_PREFIXES` (default `/api/v1/users/me`) now exempts it.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                  |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `npx vitest run src/watchers/log`: 13 files, 56 tests passed; new case: 401 on `/api/v1/users/me/heartbeat` is ignored, 403 on `/api/v1/users/other` still flagged. |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `npx tsc --noEmit -p .` and `npx eslint --max-warnings 0 src/watchers/log` print nothing.                                                                           |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | Closes on production after the deploy: no new `/users/me` 401 alert.                                                                                                |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No UI changed.                                                                                                                                                      |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_APPLICABLE | No browser flow changed.                                                                                                                                            |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No permission changed; only what the watcher reports.                                                                                                               |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No markup changed.                                                                                                                                                  |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Acceptance is the production alert list after the deploy.                                                                                                           |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Decided: only `/api/v1/users/me` is exempt, any other 401/403 under `/api/v1/users` still alerts; the list is an env value.                                         |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No money or copy.                                                                                                                                                   |
| L11  | Regression (neighbouring features still work)                           | PASS           | The whole log watcher folder passes (56 tests).                                                                                                                     |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Narrow exemption by path prefix; a probe of any other users route still alerts.                                                                                     |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | One prefix check per line.                                                                                                                                          |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user-facing copy.                                                                                                                                                |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | `apps/claw-security-watchdog/CLAUDE.md` lists the exempt prefix; Docs trailer on the commit.                                                                        |

## Findings

- A signed-out browser pings `/users/me/heartbeat` and gets 401 all day; with the log watcher now reading real logs this became an alert.

## Open gaps

- L03, L08: production alert list after the deploy.
