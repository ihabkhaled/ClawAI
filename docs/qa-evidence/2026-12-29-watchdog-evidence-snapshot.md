# QA evidence - watchdog-evidence-snapshot

Batch: watchdog-evidence-snapshot
Date: 2026-12-29
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                              |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `npx vitest run` in claw-security-watchdog: 3422 passed, 10 skipped                             |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `tsc --noEmit -p .` and `node tools/lint/lint-files.mjs --max-warnings 0` exit 0; build not run |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no running stack was called                                                                     |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | this change adds no screen or web code                                                          |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec exists for this collector                                                           |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN        | admin-only route was not called with real user accounts                                         |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | this change adds no screen at any width                                                         |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | no real alert has produced a snapshot yet                                                       |
| L09  | Product verification (it does what the owner asked, edge cases decided) | NOT_RUN        | the owner has not seen a collected snapshot yet                                                 |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, plan or customer copy changes                                                         |
| L11  | Regression (neighbouring features still work)                           | PASS           | `node --test tools/__tests__/watchdog-admin-route-only.test.mjs`: 5 passed, 0 failed            |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED                                             |
| L13  | Performance and accessibility                                           | NOT_RUN        | no load measurement was taken                                                                   |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | the change shows no user facing text                                                            |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | ADR-333 and service guide written; GitHub checks are read after push                            |

## Findings

- `npm run tunables:check`: OK, no new tunable constant.
- The caps are admin-editable registry settings through the API only; the web settings screen does not list the `watchdog` scope.

## Open gaps

- Add the `watchdog` scope to the admin web settings screen.
- Not tried against a running stack.
