# QA evidence - credit-goes-on-past-plan-limit

Batch: credit-goes-on-past-plan-limit
Date: 2026-12-25
Commits: batch r4 (one commit, made by the lead from the pack)
Verdict: PARTIAL

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                                                                                        |
| ---- | ----------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | file-service `vitest run`: 210 files passed, 1 skipped; 3015 tests passed, 14 skipped. frontend `vitest run`: 19245 passed, 20 failed (18 load timeouts, 2 a missing wallet mock, since added); the 8 failed files rerun alone: 76 passed |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS    | `npm run typecheck` 0 errors in both; oxlint 0 errors on the changed files; build not run                                                                                                                                                 |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN | No running stack with a user at the money limit                                                                                                                                                                                           |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN | No running stack with a user at the money limit                                                                                                                                                                                           |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | No committed spec drives a user to the money limit                                                                                                                                                                                        |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS    | `plan-limit-credit.test.tsx`: charging on, pilot, Free, off, unknown; `BILLING_CREDIT_TOPUP` is in the USER role of `rbac.constants.ts`, so every plan may buy                                                                            |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | No browser run; the only new element is a second button the card already has for another limit                                                                                                                                            |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN | Needs a live account at the limit                                                                                                                                                                                                         |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS    | Credit is offered only while `meteringEnabled`; off, loading and failed show the old text. Toasts, video cards and attachments keep the old text                                                                                          |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS    | Read `credit-start-gate.service.ts` and `credit-metering.utility.ts`: at the limit bought credit counts only while charging is on for the user, the same flag the wallet snapshot returns                                                 |
| L11  | Regression (neighbouring features still work)                           | PASS    | The runs in L01 cover chat limit cards, Highlight pause, media cards and transcription                                                                                                                                                    |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS    | `npm run security:check` exit 0: 3 PASS, 0 FAIL, 4 SKIPPED (OSV-Scanner and the three GitHub alert lists); no new endpoint or input                                                                                                       |
| L13  | Performance and accessibility                                           | NOT_RUN | No measurement; the wallet query is the one the composer already keeps warm                                                                                                                                                               |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | `plan-usage-limit-copy.test.ts` and the i18n guard tests pass for 13 locales; no native-speaker review and no RTL screenshot                                                                                                              |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN | Docs updated; GitHub gates exist only after the lead pushes                                                                                                                                                                               |

## Findings

A first version offered credit to everyone. While credit billing is off auth refuses at the limit even with bought
credit, so the offer was tied to the wallet's `meteringEnabled` before anything left the clone.

## Open gaps

L03, L04, L05, L07, L08: whoever verifies live, with a test account at its limit, after the deploy. L13: not planned.
L15: the lead, after the push.
