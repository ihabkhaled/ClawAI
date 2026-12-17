# QA evidence - fix-vendor-read-redos

Batch: fix-vendor-read-redos
Date: 2026-12-17
Commits: the single commit of slice/fix-ci-flakes
Verdict: DONE

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                          |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Vendor-read folder: 166 passed with `GITHUB_API_URL` set. Site tester: 70 passed. A new test feeds 200,000 opening braces and must finish under one second. |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | Typecheck is clean. Lint and format run in the commit and push hooks in Linux.                                                                              |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | No route or reply changed; the same sentences are returned.                                                                                                 |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changed.                                                                                                                                          |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_APPLICABLE | No flow changed.                                                                                                                                            |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No permission or plan check changed.                                                                                                                        |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No screen changed.                                                                                                                                          |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_APPLICABLE | Nothing a user can see changed.                                                                                                                             |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | The owner asked for green commits: the failing CodeQL step and the three open alerts are fixed at their cause.                                              |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | No money, limit or copy.                                                                                                                                    |
| L11  | Regression (neighbouring features still work)                           | PASS           | The placeholder, email and site tester specs that existed before still pass unchanged.                                                                      |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Placeholder and email checks use plain searches. WordPress is recognised by its exact link and domain. A test route is read from a map.                     |
| L13  | Performance and accessibility                                           | PASS           | The hostile text that made the old pattern slow is answered in one pass (timed in the new test).                                                            |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No user-facing text.                                                                                                                                        |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | `apps/claw-research-service/CLAUDE.md` records the pattern to avoid. GitHub checks are read after the push.                                                 |

## Findings

- CI on 89e9988ca: CodeQL `js/polynomial-redos` in `actor-input.utility.ts`. Only an admin can send that text.
- Alerts 123, 124 and 125 from 4c55f5986: two loose address checks and one unchecked route lookup, all in the site tester and its tests.

## Open gaps

- None.
