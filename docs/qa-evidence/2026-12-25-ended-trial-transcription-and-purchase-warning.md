# QA evidence - ended-trial-transcription-and-purchase-warning

Batch: file-service and frontend - transcription on bought credit, warning at the credit purchase
Date: 2026-12-25
Commits: (fill in after committing)
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                           |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Red first. Real PostgreSQL and Redis: credit-bought-continuation.postgres 17 of 17, the new case failed without the reserve rule. vitest file-service src/modules/files all passing, shared-entitlements 308 |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit of file-service; commit hooks typecheck and lint the staged workspaces                                                                                                                          |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | Needs the deploy                                                                                                                                                                                             |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | The dialog line was not looked at in a browser                                                                                                                                                               |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No e2e spec covers an ended trial                                                                                                                                                                            |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | vitest transcription-trial-gate: paying, Free in trial, bought credit, administrator, ended trial                                                                                                            |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | One paragraph in an existing dialog, not measured                                                                                                                                                            |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Needs the deploy                                                                                                                                                                                             |
| L09  | Product verification (it does what the owner asked, edge cases decided) | FAIL           | Chat, Live, Highlight and deep research stay refused for an ended trial                                                                                                                                      |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | vitest credit-bought-continuation.postgres: one of two calls held, plan grant unchanged                                                                                                                      |
| L11  | Regression (neighbouring features still work)                           | PASS           | vitest file-service modules/files, live-service trial 5 passed, shared-entitlements 308; 4 settings translation tests fail on the base, videoStory keys, not in this diff                                    |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | vitest transcription-trial-gate: unreadable answer refuses; strict is still the default                                                                                                                      |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | One paragraph with role note                                                                                                                                                                                 |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | billing.credit.trialEnded in 13 locales and i18n.types; vitest i18n run                                                                                                                                      |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Docs updated; no GitHub run yet                                                                                                                                                                              |

## Findings

1. Chat, Live, Highlight and deep research are not opened: not every paid step of them is held at the reserve.

## Open gaps

L03, L04, L08: after the deploy. L09: four surfaces.
