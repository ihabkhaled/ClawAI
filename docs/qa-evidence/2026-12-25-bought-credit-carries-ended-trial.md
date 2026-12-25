# QA evidence - bought-credit-carries-ended-trial

Batch: auth and image - bought credit carries an ended trial for generations it pays
Date: 2026-12-25
Commits: (fill in after committing)
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                   |
| ---- | ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Red first. auth credit, entitlements and deep-research folders, shared-entitlements 308, image-service 1353          |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc clean in auth and image; shared-entitlements built; lint through the commit hooks                                |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | Needs the deploy and charging on                                                                                     |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changed                                                                                                    |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No e2e spec covers an ended trial                                                                                    |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | Ended trial with and without bought credit; administrator path unchanged                                             |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No frontend change                                                                                                   |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Charging is off in production                                                                                        |
| L09  | Product verification (it does what the owner asked, edge cases decided) | FAIL           | Chat and transcription are not covered yet: still refused                                                            |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Only bought credit is held; the plan grant is never touched; unpriced is refused                                     |
| L11  | Regression (neighbouring features still work)                           | PASS           | vitest: auth credit+entitlements+deep-research all passing, shared-entitlements 308 passed, image-service 1353 tests |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Internal route; strict by default; an unreadable wallet refuses                                                      |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | One trial read added per credit reserve                                                                              |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No new text                                                                                                          |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Docs updated; no GitHub run yet                                                                                      |

## Findings

1. Chat, transcription, live, Highlight and research stay refused for an ended trial.

## Open gaps

L03, L08: after the deploy. L09: chat and transcription.

Review fix (same day): the ended-trial rule at the reserve applies only while charging is on. Red first (3 cases),
then vitest auth credit, entitlements and deep-research 1259 passed; the database spec 17 of 17.
