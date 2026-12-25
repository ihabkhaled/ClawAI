# QA evidence - plan-shares-and-price-screens

Batch: plan-shares-and-price-screens
Date: 2026-12-25
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                      |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest in container claw-linux-push (/tmp/prices, Node v26.15.1, 6 workers), related files only: Test Files 138 passed, Tests 4855 passed. New: billing-plan-card-credit (3), plan-terms.utility (3), user-subscription-plan-terms (2)                  |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit on claw-frontend clean; oxlint: 0 warnings, 0 errors on 78 files; prettier --check clean; next build --webpack of the frontend completed; npm run tunables:check OK                                                                        |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | frontend only; the API fields (planTerms, terms, costLimitPercentBps) are not sent by any released auth-service yet                                                                                                                                     |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS           | headless Chromium on a local production build with mocked API answers: 18 pictures .clawai-lab/research/waves/screens/w4-prices-*; 0 console errors, no document sideways scroll. Not the real stack or real data                                       |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no committed e2e spec covers these two screens and none was run                                                                                                                                                                                         |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN        | browser pass used one mocked user and one mocked admin; no FREE/paid/admin walk on a real stack                                                                                                                                                         |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | only 390 and 1440 wide, portrait-height, en and ar, light and dark were seen; no third width and no landscape                                                                                                                                           |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | the owner has not walked it; needs the auth fields released                                                                                                                                                                                             |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | billing mock with planTerms 10000000 shows Pro card $10.00 while the active price would give $12.00 (w4-prices-billing-en-light-1440); without planTerms the Pro card has no credit amount (w4-prices-billing-noterms-en-light-1440); Team keeps $24.00 |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | admin preview for $25, 40% and 20% reads credit $10.00, limit $5.00, kept $10.00 monthly and $5.83 yearly (25-10-5; 250/12-15), before card fees and servers (w4-prices-admin-en-dark-390); the money limit is in no customer screen                    |
| L11  | Regression (neighbouring features still work)                           | PASS           | the same 138-file run includes the neighbouring billing, admin plans, i18n and public page tests                                                                                                                                                        |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN        | npm run security:check was not run by this agent. The new fields are validated with Zod at the repository edge (plan-terms.utility tests); no new route or permission                                                                                   |
| L13  | Performance and accessibility                                           | NOT_RUN        | no axe or performance run                                                                                                                                                                                                                               |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | src/lib/i18n tests passed inside the L01 run for the 13 locales; ar screens show dir=rtl. No native-speaker review of the new texts                                                                                                                     |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | docs updated; nothing is committed, so no GitHub gate has run and .ai manifests are not regenerated (lead)                                                                                                                                              |

## Findings

- The plan cards took credit from the active price for every card, so a customer's own plan showed a figure they do not get after a price change. Fixed: the own-plan card reads `planTerms`, and shows no amount when it is missing.
- Response values are now checked at the edge: a malformed `planTerms` or `terms` reads as null, a malformed limit share is dropped.

## Open gaps

- L05, L06, L07, L08, L13: lead or QA team, on a real stack after auth-service sends the fields.
- L12: lead runs `npm run security:check` before landing.
- L15: lead, at landing.
