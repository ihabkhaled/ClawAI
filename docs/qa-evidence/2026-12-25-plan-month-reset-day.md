# QA evidence - plan-month-reset-day

Batch: plan-month-reset-day
Date: 2026-12-25
Commits: batch r7 (one commit, held until the paid-months auth change lands)
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                    |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest on plan limit, plan usage, chat limit, highlight, billing, credit and i18n tests: 175 files, 5597 tests (9 billing page failures, a prop not read by the card, then fixed: billing, plan page and credit 20 files, 134 passed) |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | frontend `npm run typecheck` 0 errors and oxlint 0 errors on the changed files; build not run                                                                                                                                         |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | No backend file changes                                                                                                                                                                                                               |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | Needs the auth change running and a user at the money limit                                                                                                                                                                           |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No committed spec drives a user to the money limit                                                                                                                                                                                    |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | The day comes from the user's own wallet for every plan; admin-only texts stay on admin screens                                                                                                                                       |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | Text only, no browser run                                                                                                                                                                                                             |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Needs a live paying account at its limit                                                                                                                                                                                              |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Tested: reset day known, unknown, past (grace); last paid month; plan ending before the reset; no grant; token texts unchanged                                                                                                        |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Read the paid-months rule in `docs/business/plan-allowances.md`; ending a plan now drops only the grant bucket (`CreditWalletService.expiryStep` decrements `grantMicroUsd` only), so bought credit stays                             |
| L11  | Regression (neighbouring features still work)                           | PASS           | The runs in L01 cover the chat limit card, Highlight pause and billing screens                                                                                                                                                        |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Text and formatting only: no new request, input or endpoint; `security:check` exit 0: 3 PASS, 0 FAIL, 4 SKIPPED (OSV and GitHub alert lists)                                                                                          |
| L13  | Performance and accessibility                                           | NOT_RUN        | No measurement; no new query (the wallet is already loaded by the card)                                                                                                                                                               |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | Copy tests for 13 locales: `{date}` only in the dated texts; no native-speaker review                                                                                                                                                 |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Docs updated; GitHub gates exist only after the push                                                                                                                                                                                  |

## Findings

The admin "Provider cost this month" note named the 1st of the month, while the other window's auth change counts a
paying user's paid month there. The note was reworded in all 13 languages.

## Open gaps

A subscription still auto-collected by a gateway would also be told it ends: the API sends no field for that.

L04, L05, L07, L08: whoever verifies live after both changes are deployed. L13: not planned. L15: the lead.
The paused Highlight job reads the wallet only if the wallet query answers; otherwise it shows the undated sentence.
