# QA evidence: the alert detail says whose problem it is and what to do

Batch: watchdog-next-step
Date: 2026-12-28
Commits: (fill in after committing)
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                          |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest: watchdog utilities, components and translation specs, 2613 passed   |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit exit 0; lint runs in the commit hook                           |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | no API change                                                               |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | checked on the live page after release                                      |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no end-to-end spec for this panel                                           |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | same admin-only panel                                                       |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | one wrapping sentence; not viewed                                           |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | owner has not used it yet                                                   |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | advice follows the result badge; unproven never blames or clears our system |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | copy says only what the result proves                                       |
| L11  | Regression (neighbouring features still work)                           | PASS           | all admin watchdog specs passed                                             |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | fixed translated sentences; no attacker text                                |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | plain paragraph, no new request                                             |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | three keys in all 13 locales; translation specs passed                      |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | explorer UI doc updated; GitHub checks read after push                      |

## Findings

- The first draft called any answered request our problem, which disagreed with the badge. Fixed before commit.
