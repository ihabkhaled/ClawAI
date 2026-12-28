# QA evidence: block accounts seen on an attacking address

Batch: attack-block-endpoint
Date: 2026-12-28
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                            |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | auth: npx vitest run src/modules/abuse-defense src/modules/anti-abuse, 34 files, 366 tests passed; frontend: npx vitest run abuse, 149 passed |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit shows no abuse, attack or banned-device error in auth or frontend; lint runs in the commit hook                                  |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no curl against a running auth service                                                                                                        |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | one new label in the admin abuse history, not viewed in a browser                                                                             |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no end-to-end spec added for a blocked device                                                                                                 |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | admins and super admins skipped (attack-block.service.spec.ts); route is service-token only (abuse-controllers.spec.ts)                       |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no user interface changed in this change                                                                                                      |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | owner cannot exercise it until the watchdog creates marks                                                                                     |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | every account on the address is blocked, already banned ones still get marks, one failure does not stop the rest (spec)                       |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, limit or public claim changed                                                                                                       |
| L11  | Regression (neighbouring features still work)                           | PASS           | all abuse-defense and anti-abuse specs passed, including lifetime-ban flagging that must not block                                            |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | service token guard, strict zod body, address validated as IPv4 or IPv6; audit line carries no address                                        |
| L13  | Performance and accessibility                                           | NOT_RUN        | one extra indexed count per sign-in attempt, not measured                                                                                     |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | label added in all 13 locales, frontend abuse tests passed                                                                                    |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | docs updated (ADR-233, auth service guide); GitHub checks are read after the push                                                             |

## Findings

- The endpoint has no caller yet; the watchdog change comes next.
