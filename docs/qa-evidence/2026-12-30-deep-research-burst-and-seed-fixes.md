# QA evidence - deep-research-burst-and-seed-fixes

Batch: deep-research-burst-and-seed-fixes
Date: 2026-12-30
Commits: the commit that adds this record
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                       |
| ---- | ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | auth 63 files, 1183 passed, 318 skipped (database); research deep specs 54 files, 787 passed, 78 skipped |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `tsc --noEmit` clean in auth and research; hooks run lint and typecheck; build left to CI                |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | patch author ran real auth and research in throwaway containers; not repeated here                       |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no screen changed                                                                                        |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec run here                                                                                     |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no route, permission or plan gate changed                                                                |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | server only                                                                                              |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs a deployed build                                                                                   |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | a burst answers 503 DEEP_RESEARCH_ADMISSION_UNAVAILABLE instead of 500; a fresh database seeds           |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | nothing charged or held on the refused start; no price or limit changed                                  |
| L11  | Regression (neighbouring features still work)                           | PASS           | auth 1183 passed, 0 failed; research 787 passed, 0 failed                                                |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | auth seeder spec and admission spec: 0 failed; no route or secret changed                                |
| L13  | Performance and accessibility                                           | NOT_RUN        | author load run (200 starts at once) not repeated on this base                                           |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no new user-facing text                                                                                  |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | auth and research guides updated; GitHub checks read after the push                                      |

## Findings

1. High, fixed: the abuse-defense seeder failed on a fresh database, so later seeders and the first admin were skipped.
2. Medium, fixed: a burst of Deep research starts answered 500.

## Open gaps

- At 1680 simultaneous admits auth still answered 500 for some (author's run); research never sends that many.
