# QA evidence - deep-research-sources-focus-and-notice

Batch: deep-research-sources-focus-and-notice
Date: 2026-12-31
Commits: this commit
Verdict: PARTIAL

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                                                                                                                |
| ---- | ----------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | vitest: research deep-research, tunable-settings, search and vendor-read 2667 passed, 152 skipped (they need PostgreSQL); auth notifications and email 1433; web i18n, deep research, constants and hooks 6702; shared-types enums 65                             |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS    | `npm run typecheck` exit 0 in research, auth and frontend; oxlint --quiet with no error on the changed files of 4 workspaces. Production build not run (GitHub CI)                                                                                                |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN | no stack started; routes ran through a real Nest HTTP app with a fake repository                                                                                                                                                                                  |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN | no stack started; component tests only                                                                                                                                                                                                                            |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | no e2e spec covers these screens                                                                                                                                                                                                                                  |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS    | `deep-research-routes.spec.ts`: resume with a focus is owner only (404 for another user) and needs a job with an accepted limit                                                                                                                                   |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | no browser run                                                                                                                                                                                                                                                    |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN | needs a running stack with the switches on                                                                                                                                                                                                                        |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS    | rows 3.4, 4.1 notice, 6.3 warning, 6.7, 6.11 and the source access matrix, each with a named spec                                                                                                                                                                 |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS    | a new focus moves no money and no limit; more social rounds stay inside the job limit; every new number is a registry setting (`tunables:check` OK) and is off                                                                                                    |
| L11  | Regression (neighbouring features still work)                           | PASS    | PostgreSQL 16 throwaway: query plans 5, retention 8, pause race 18, ledger 23, money outlives 13, fence 14 (1 skipped), newer rule 2, report money 19, report 6, jobs 15                                                                                          |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS    | `npm run security:check` 7 PASS, 0 FAIL, 0 SKIPPED; no vendor text in warnings, no topic in the notice, a credential in a new focus is refused                                                                                                                    |
| L13  | Performance and accessibility                                           | NOT_RUN | the extreme job ran on mocks only (28 s); no screen reader run                                                                                                                                                                                                    |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | all new texts in 13 locales, parity tests in the 6702 and 1433; no native reader, no RTL view                                                                                                                                                                     |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS    | docs shipped with the change; v1.367.5 is live: on 4984e95d2d CI, CodeQL, Lighthouse, Start check, ai-native-os and the wiki publish passed, and the production deploy (Release run 53040917904, commit 525321d134) finished with success on 2026-12-31 22:35 UTC |

## Findings

Before the fix, the probe of vendor errors inside HTTP 200 had 110 failing cases of 181. The source is fixed, not the tests.
The PostgreSQL runs other than query plans and retention were made before the expiry notice was added.

## Open gaps

L03, L04, L05, L07, L08, L13: whoever lands the change or turns a switch on, before the switch.
No paid vendor was called: the vendors' shapes come from recorded and documented answers.
