# QA evidence: the watchdog blocks the accounts behind a blocked address

Batch: watchdog-blocks-accounts
Date: 2026-12-28
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                          |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | npx vitest run src/response in claw-security-watchdog: 8 files, 96 tests passed                             |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit clean in claw-security-watchdog; lint runs in the commit hook                                  |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no curl against a running watchdog and auth service                                                         |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no screen changed; the counts appear inside the existing block reason                                       |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no end-to-end spec added for a blocked device                                                               |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | administrator addresses are refused before any account call; auth skips admin accounts                      |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no user interface changed in this change                                                                    |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | owner cannot exercise it until the watchdog creates marks                                                   |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | a failed account call still blocks the address (block-service.ts); counts are written into the reason       |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, limit or public claim changed                                                                     |
| L11  | Regression (neighbouring features still work)                           | PASS           | all abuse-defense and anti-abuse specs passed, including lifetime-ban flagging that must not block          |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | fixed endpoint behind assertSafeRequestUrl, service token, redirect error, 10 s timeout, nothing from an AI |
| L13  | Performance and accessibility                                           | NOT_RUN        | one extra indexed count per sign-in attempt, not measured                                                   |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no new user-visible text                                                                                    |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | ADR-282 updated; GitHub checks are read after the push                                                      |

## Findings

- The address block stays 24 h; 7 days needs a root restart of the host helper.
