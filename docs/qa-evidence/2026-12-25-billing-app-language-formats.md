# QA evidence - billing-app-language-formats

Batch: billing-app-language-formats
Date: 2026-12-25
Commits: batch r4c (one commit)
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                 |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `app-locale-format` (en, de, ar) and its guard ran red first; full frontend run: 1530 of 1532 files passed, the two others (`rss.service`, `public-page-metadata`) hit the 5 s timeout under load and passed alone |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | frontend `npm run typecheck` and `npm run lint` 0 errors; build not run                                                                                                                                            |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | No backend file changes                                                                                                                                                                                            |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS           | Headless, mocked API: billing, usage, my plan and credit history in en, ar, de; EGP prices show the "converted from" line in order in Arabic; no page errors, raw keys or sideways scroll                          |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No committed spec reads these values                                                                                                                                                                               |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | Formatting only; no role or plan rule                                                                                                                                                                              |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | Two widths and RTL run; landscape not run                                                                                                                                                                          |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Needs the live catalog                                                                                                                                                                                             |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Dates and numbers follow the app language; a missing date shows a dash                                                                                                                                             |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Amounts unchanged; only invisible direction marks were added around right-to-left display amounts                                                                                                                  |
| L11  | Regression (neighbouring features still work)                           | PASS           | Full frontend test run (L01); admin plan list and usage-by-app tables got the same helpers                                                                                                                         |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Display formatting only: no new request, input or endpoint                                                                                                                                                         |
| L13  | Performance and accessibility                                           | NOT_RUN        | No measurement                                                                                                                                                                                                     |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | No text changed; en, ar, de seen on screen; other locales use the same helpers                                                                                                                                     |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Docs updated; GitHub gates exist only after the push                                                                                                                                                               |

## Findings

In Arabic the "converted from" line under a local price read `$US`: the display-currency formatter did not isolate the
amount. It does now.

## Open gaps

L05, L07, L08: whoever verifies live. L13: not planned. L15: the lead. Admin pages outside the billing, plan, usage and
pricing walk still format dates with the browser language.
