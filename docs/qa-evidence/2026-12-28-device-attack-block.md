# QA evidence - device-attack-block

Batch: device-attack-block
Date: 2026-12-28
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                              |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | npx vitest run src/modules/abuse-defense src/modules/anti-abuse in claw-auth-service: 33 files, 361 tests passed                |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | prisma validate passed; tsc --noEmit shows no abuse or banned-device error; lint runs in the commit hook                        |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no curl against a running auth service; nothing creates ATTACK_BLOCK marks yet                                                  |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no screen changed; the refusal reuses the existing sign-up message                                                              |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no end-to-end spec added for a blocked device                                                                                   |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN        | admin exemption belongs to the mark creator, which is the next change                                                           |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no user interface changed in this change                                                                                        |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | owner cannot exercise it until the watchdog creates marks                                                                       |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | refusal happens before the password check, tested in login-screening.service.spec.ts; expired marks are excluded by the query   |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, limit or public claim changed                                                                                         |
| L11  | Regression (neighbouring features still work)                           | PASS           | all abuse-defense and anti-abuse specs passed, including lifetime-ban flagging that must not block                              |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | commit security review found one mark overwriting another; fixed by putting reason_code in the unique key and the update filter |
| L13  | Performance and accessibility                                           | NOT_RUN        | one extra indexed count per sign-in attempt, not measured                                                                       |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no new user-visible text                                                                                                        |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | docs updated (ADR-233, auth service guide, schema); GitHub checks are read after the push                                       |

## Findings

- Agent's expiry filter was not valid Prisma and froze the clock at start-up; its re-activation would have made a block permanent. Both fixed by the lead.
- Migration was run inside a rolled-back transaction on the local auth database.

## Open gaps

- L03, L05, L06, L08: with the watchdog caller, the next change.
- L13: not planned.
- L15: lead reads the checks after the push.
- The first commit (e26b71f0e) held only the migration and this record; the code is in the commit after it.
