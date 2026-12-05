# QA evidence - seed-security-watchdog-permission

Batch: seed-security-watchdog-permission
Date: 2026-12-05
Commits: (fill in after committing)
Verdict: DONE

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `vitest run src/common/constants/__tests__/rbac-seed-sync.spec.ts` in claw-auth-service: 6 passed (it was 2 failed on main CI run 47571026678 with 98 vs 99 permissions).                         |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | Two lines added to .cjs seed arrays; eslint and prettier ran in the pre-commit hook and the auth typecheck passed there.                                                                          |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | No endpoint changed: only the permission catalog the seeders write at deploy.                                                                                                                     |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No UI changed.                                                                                                                                                                                    |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_APPLICABLE | No browser flow changed; the seed-sync spec in L01 is the automated check.                                                                                                                        |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | The permission already existed in the enum and ADMIN_PERMISSIONS; the seeders now carry it so the role matrix can list it. No role gains a new grant.                                             |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No UI changed.                                                                                                                                                                                    |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_APPLICABLE | No user-facing behaviour changed.                                                                                                                                                                 |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Intent: the Security watchdog admin page needs its permission in the catalog; the commit ead694fe5 added it to the enum but not the seeders. Fixed by adding it to both.                          |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No money, limit or claim involved.                                                                                                                                                                |
| L11  | Regression (neighbouring features still work)                           | PASS           | The other five rbac-seed-sync tests still pass (USER defaults, ADMIN all permissions).                                                                                                            |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Adds a catalog entry only; ADMIN already held the permission in code. No secret, input path or authz rule changed. The permission stays off the USER default set (the USER-defaults test passes). |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | No runtime path changed.                                                                                                                                                                          |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No copy changed.                                                                                                                                                                                  |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | No further doc is needed; the permission is already documented with the watchdog service. CI on main run 47571026678 was read and this is its only failing test.                                  |

## Findings

The watchdog commit added ADMIN_SECURITY_WATCHDOG_MANAGE to the enum but not to prisma/seed.cjs and seed-permissions.cjs; rbac-seed-sync failed CI on main. Fixed.

## Open gaps

None.
