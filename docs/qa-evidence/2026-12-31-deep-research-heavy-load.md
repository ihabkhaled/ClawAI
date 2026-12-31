# QA evidence - deep-research-heavy-load

Batch: deep-research-heavy-load
Date: 2026-12-31
Commits: the commit that lands dr32-load-review
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | research deep-research and account-deletion 1274 passed, 3 shared-database postgres files passed one by one; the new test fails without the fix (7 counted, 1 done became 0, 0). auth credit and deep-research-allowance 1331 passed, 356 skipped |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | typecheck and oxlint clean for research deep-research and auth credit; both images build                                                                                                                                                          |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | scripted calls on the real start, cancel, delete, admit and settle routes in the load lane                                                                                                                                                        |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no web change                                                                                                                                                                                                                                     |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | `scripts/qa/deep-research-load`: double, flood, burst, perUser, cancels, paid, crash, deleted, auth                                                                                                                                               |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no permission or entitlement change                                                                                                                                                                                                               |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no web change                                                                                                                                                                                                                                     |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | no running product stack                                                                                                                                                                                                                          |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | a delete before the settlement changed no charge into a refund, 0 of 6 jobs                                                                                                                                                                       |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | after each scenario wallets equal what live and delivered jobs keep                                                                                                                                                                               |
| L11  | Regression (neighbouring features still work)                           | NOT_RUN        | the hold change is shared by chat and every paid surface; only the auth credit tests cover them                                                                                                                                                   |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `security-check.mjs`: 7 PASS, 0 FAIL, 0 SKIPPED; another user's cancel is 404                                                                                                                                                                     |
| L13  | Performance and accessibility                                           | PASS           | 100 starts at once: p50 5.2 s, p95 6.3 s; a few hundred at once are partly refused with 503, nothing held                                                                                                                                         |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no text change                                                                                                                                                                                                                                    |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | change records, service guide, skill and lane README are in the patch; knowledge build, tunables check and GitHub gates run at landing                                                                                                            |

## Findings

1. Removing a job wiped the counts it is priced on (newer price rules, not switched on). Fixed.
2. Parallel holds could refuse a user who had bought credit. Fixed for holds that are open at the same time; live for every
   paid surface until this lands. A hold taken and settled in between can still cause a refusal (see the change record).
3. A 503 on start is frequent under a few hundred simultaneous presses (plan lookup budget 3 s). Not changed.

## Open gaps

L08, L11, L15.
