# QA evidence - prisma-8-migration

Batch: prisma-8-migration
Date: 2026-12-31
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status  | Evidence or reason                                           |
| ---- | ----------------------------------------------------------------------- | ------- | ------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | NOT_RUN | write the reason, or replace with PASS and the real evidence |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN | write the reason, or replace with PASS and the real evidence |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN | write the reason, or replace with PASS and the real evidence |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN | write the reason, or replace with PASS and the real evidence |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | write the reason, or replace with PASS and the real evidence |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN | write the reason, or replace with PASS and the real evidence |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | write the reason, or replace with PASS and the real evidence |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN | write the reason, or replace with PASS and the real evidence |
| L09  | Product verification (it does what the owner asked, edge cases decided) | NOT_RUN | write the reason, or replace with PASS and the real evidence |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_RUN | write the reason, or replace with PASS and the real evidence |
| L11  | Regression (neighbouring features still work)                           | NOT_RUN | write the reason, or replace with PASS and the real evidence |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN | write the reason, or replace with PASS and the real evidence |
| L13  | Performance and accessibility                                           | NOT_RUN | write the reason, or replace with PASS and the real evidence |
| L14  | i18n (13 locales, RTL)                                                  | NOT_RUN | write the reason, or replace with PASS and the real evidence |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN | write the reason, or replace with PASS and the real evidence |

## Findings

(bugs found while testing, what was fixed, what is still open and why)

## Open gaps

(every NOT_RUN or FAIL lane again, with who closes it and when)
