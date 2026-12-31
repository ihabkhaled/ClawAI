# QA evidence - deep-research-routing-scope-evidence

Batch: deep-research-routing-scope-evidence
Date: 2026-12-31
Commits: (fill in after committing)
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                      |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest: research-service `deep search tunable` 2881 passed, 152 skipped; chat-service `deep-research` 520 passed, 10 skipped; frontend `i18n locale deep-research registry` 6833 passed |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `tsc --noEmit` clean in research-service and chat-service, frontend typecheck clean; oxlint and prettier clean on changed files. No production build (GitHub CI)                        |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no running stack for this worktree                                                                                                                                                      |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | no running stack                                                                                                                                                                        |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec covers these choices                                                                                                                                                        |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no route, permission or plan check changes                                                                                                                                              |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | new collapsed panel on the start card, not opened in a browser                                                                                                                          |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs a live job                                                                                                                                                                        |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | plan 6.2, 6.3, 6.5, 6.6, 6.8: `deep-scope-routing-evidence.spec.ts`; gaps listed in the change note                                                                                     |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | no price, hold or cap changes; language searches use the job's own query and money caps                                                                                                 |
| L11  | Regression (neighbouring features still work)                           | PASS           | the search and tunable-settings suites of research-service, counts in L01                                                                                                               |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check` 7 PASS, 0 FAIL, 0 SKIPPED; new input is bounded (enums, 60 tags, ISO dates); model queries are vetted as before                                                |
| L13  | Performance and accessibility                                           | NOT_RUN        | source comparison is capped at 300 notes; the new controls are labelled but not audited                                                                                                 |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | 17 new interface strings, 2 report marks and 5 admin setting texts in the 13 languages; no native reader                                                                                |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | docs are in the patch; nothing pushed; `knowledge:generate` is for the landing commit                                                                                                   |

## Findings

A new test mock was needed where gap rounds now read the website of each page.

## Open gaps

L03, L04, L05, L07, L08, L13, L15: whoever lands the patch.
