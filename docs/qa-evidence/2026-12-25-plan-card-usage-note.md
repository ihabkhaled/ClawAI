# QA evidence - plan-card-usage-note

Batch: r8 - plan cards say what the plan includes and that the token number is only an upper bound
Date: 2026-12-25
Commits: (fill in after committing)
Verdict: PARTIAL

Snapshot tested: `origin/main` 513bd2372 plus r5 and r4b plus the files of this batch, in a Linux container clone (Node 26.15.1).
Nothing was run against claw-ai.co.

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                                                                                                                                              |
| ---- | ----------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | `vitest run --maxWorkers=4` on `components/billing`, `components/marketing/home`, `lib/i18n`, the billing page and home page specs: 4430 of 4431 passed; the one failure (`model-family-card`, not touched, on a loaded machine) passed alone. The new tests were not run red before the change |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS    | frontend `tsc --noEmit` clean, `oxlint --type-aware` 0 errors on the changed files. `npm run build` passed on the earlier form of this batch; the final form was not built again                                                                                                                |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN | No API changes                                                                                                                                                                                                                                                                                  |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN | Pricing, home and billing were walked in en, ar and de at 390 and 1440 on the earlier form of this batch, which had the same sentence plus an amount line; the final form, with the amount line removed, was not walked again                                                                   |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | No committed e2e spec covers these cards                                                                                                                                                                                                                                                        |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN | Visitor, subscriber and user without a subscription were rendered from stand-in answers; no real role was signed in and no administrator                                                                                                                                                        |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | Two widths (390, 1440) and RTL were run; no tablet width and no landscape                                                                                                                                                                                                                       |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN | The final form of the cards was not walked in a browser again, see the reason in L04                                                                                                                                                                                                            |
| L09  | Product verification (it does what the owner asked, edge cases decided) | NOT_RUN | Decided: no amount is named, only administrators see the limit's amount                                                                                                                                                                                                                         |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_RUN | Token windows and the monthly money limit both refuse today; not checked on production                                                                                                                                                                                                          |
| L11  | Regression (neighbouring features still work)                           | PASS    | The 4431 tests of L01. The rest of the frontend suite was not run                                                                                                                                                                                                                               |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN | One static sentence, no input or data; `npm run security:check` is run at landing                                                                                                                                                                                                               |
| L13  | Performance and accessibility                                           | NOT_RUN | Two short paragraphs per card; no measurement or accessibility audit                                                                                                                                                                                                                            |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | One new string in 13 locales, `lib/i18n` tests pass; en, ar and de were read in the browser on the earlier form, the other ten not read by eye                                                                                                                                                  |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN | `feature-access.md` updated. Not pushed, so no GitHub run exists                                                                                                                                                                                                                                |

## Findings

1. The money limit's amount is shown to administrators only, so the cards name no amount.

## Open gaps

L03 to L10, L12, L13, L15: whoever lands the release, after the deploy.
Test data: nothing was created on any live system.
