# QA evidence - tool-argument-retry

Batch: tool-argument-retry
Date: 2026-12-29
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | chat-messages vitest: 577 files passed, 1 skipped; 9465 tests passed, 12 skipped; new ones failed first           |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit exit 0, prettier and oxlint clean, npm run build exit 0 on claw-chat-service                         |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no running stack was called                                                                                       |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | the fix is not deployed to the UI that was used                                                                   |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec was run                                                                                               |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no role or plan tier changed                                                                                      |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen changed                                                                                                 |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | not walked on a deployed build                                                                                    |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | cut-off native arguments get three repairs and other bad JSON one; prose mentions stay answers; all by unit tests |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_RUN        | a cut-off call can now cost up to three paid repair turns instead of one; not measured                            |
| L11  | Regression (neighbouring features still work)                           | PASS           | full chat-messages vitest run passed                                                                              |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN        | security check not run                                                                                            |
| L13  | Performance and accessibility                                           | NOT_RUN        | no load measurement                                                                                               |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user text changed                                                                                              |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | docs updated; GitHub checks are read after the push                                                               |

## Findings

- A closing answer that mentioned the protocol discriminator failed the run; seen during this work, the cause is inferred and reproduced by a unit test.

## Open gaps

- Not deployed and not verified live.
- A cut-off object that ends in a closing brace still gets one repair.
