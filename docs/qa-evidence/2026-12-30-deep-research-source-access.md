# QA evidence - deep-research-source-access

Batch: deep-research-source-access
Date: 2026-12-30
Commits: the commit that adds this record
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                    |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Linux container: research-service vitest 355 files passed, 3 skipped, 4836 tests passed, 42 skipped; frontend vitest (research components, utilities, i18n) 476 files, 9456 passed                                                                    |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN        | tsc --noEmit clean in both, oxlint of changed files 0 warnings, prettier clean, research-service build clean; the frontend production build was not run                                                                                               |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | new code is not deployed; instead the new BraveAdapter ran with the real key through SearchExecutionService (execute: 5 results with 31540 chars; executeEnginePage: 5 Reddit results with 56728 chars; health check healthy; web fallback 3 results) |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | the source row label is covered by component tests only                                                                                                                                                                                               |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no deep research job was run end to end                                                                                                                                                                                                               |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no route, permission or plan limit changed                                                                                                                                                                                                            |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no layout changed                                                                                                                                                                                                                                     |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs a deployed deep research job                                                                                                                                                                                                                    |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | provider text counts as a read only when the site's rules allow it; a refused or short text stays unread; a never-tried source is no longer shown as "couldn't be opened" (deep-job-provider-read.spec.ts, coverage utility tests)                    |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | a text read costs no page fetch (pagesUsed unchanged); Brave template price 5000 micro-USD matches $5 per 1000; new token budgets are registry settings, npm run tunables:check OK                                                                    |
| L11  | Regression (neighbouring features still work)                           | PASS           | full research-service suite passed; publicConfig llmContext false keeps the old Brave web search                                                                                                                                                      |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | security:check 7 PASS 0 FAIL (npm audit, gitleaks, OSV-Scanner, workflow pins, code-scanning, Dependabot and secret alerts 0 open); upload guard tests pass                                                                                           |
| L13  | Performance and accessibility                                           | NOT_RUN        | no load test; the read step is bounded by the job's fetches per slice and page phase deadline                                                                                                                                                         |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | two new setting texts in 13 locales; frontend i18n tests passed                                                                                                                                                                                       |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | docs updated and knowledge:check OK in the container; GitHub gates are read after the push                                                                                                                                                            |

## Findings

The large job of 2026-12-30 found 426 sources, read 90 and never tried 326 (page cap 100), yet the screen
called them "couldn't be opened". Sites that refuse our reader stayed unread although providers hand back their
text. SerpAPI Google, Exa and Firecrawl were marked out of credit, and every paid platform source switch was off.

## Open gaps

L02 frontend build, L03, L05, L08 and L15: the pre-push gates, then one small deep research job after deploy.
L12: the scanners that were skipped run in CI.
