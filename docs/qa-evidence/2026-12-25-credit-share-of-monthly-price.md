# QA evidence - credit-share-of-monthly-price

Batch: credit-share-of-monthly-price
Date: 2026-12-25
Commits: batch r4b (one commit)
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                  |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest `credit-rate-copy` (13 locales) and `billing-plan-card-credit`: 16 tests passed                                                                                              |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | frontend `npm run typecheck` 0 errors and oxlint 0 errors on the changed files; build not run                                                                                       |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | No backend file changes                                                                                                                                                             |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS           | Headless, mocked API: `/pricing` and `/billing`, monthly and yearly, en, ar, de, 390 and 1280 px, light and dark; the voice-note failure text in German on a phone is no longer cut |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No committed spec reads this line                                                                                                                                                   |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | Text and one height value; no role or plan rule                                                                                                                                     |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | Two widths and RTL run; landscape not run                                                                                                                                           |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Needs the live catalog                                                                                                                                                              |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | The line reads "of the monthly price" on every term; the percentage is `paygCreditPercentBps`                                                                                       |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | The cards compute the credit from the MONTHLY price (`billing-plan-card.tsx`) on every term                                                                                         |
| L11  | Regression (neighbouring features still work)                           | PASS           | Attachment tray checked in the same browser run; its height limit grew on phones                                                                                                    |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Text and one CSS value: no new request, input or endpoint                                                                                                                           |
| L13  | Performance and accessibility                                           | NOT_RUN        | No measurement                                                                                                                                                                      |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | All 13 lines tested; en, ar, de seen on screen; no native-speaker review                                                                                                            |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Docs updated; GitHub gates exist only after the push                                                                                                                                |

## Findings

A German voice note refused at the money limit had its last line cut inside the attachment tray on a phone. The
tray's phone height limit went from 144 to 192 px.

## Open gaps

L05, L07, L08: whoever verifies live. L13: not planned. L15: the lead.
