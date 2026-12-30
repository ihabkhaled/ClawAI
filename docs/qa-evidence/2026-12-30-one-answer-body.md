# QA evidence - one-answer-body

Batch: one-answer-body
Date: 2026-12-30
Commits: the commit that adds this record
Verdict: PARTIAL

Every web chat surface draws its answer through one shared body, and the live answer is markdown in parts (ADR-349).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                  |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | whole frontend vitest passed (1576 files, 19842 tests)                                              |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | frontend tsc and oxlint on changed files clean; build is left to the push hooks                     |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | no server, route or payload changed                                                                 |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | no stack was started from the throwaway copy                                                        |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | needs a running stack                                                                               |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no route, permission or plan limit changed                                                          |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | direction is asserted in jsdom only; widths need a browser                                          |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs a running stack                                                                               |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | every listed surface uses the shared body; open fences, lists and HTML blocks are never cut         |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no price, limit, call or claim changed                                                              |
| L11  | Regression (neighbouring features still work)                           | PASS           | whole frontend suite passes, effort lines included                                                  |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | same sanitizer on every surface; script and handler test; 200,000 character splitter test; gitleaks |
| L13  | Performance and accessibility                                           | PASS           | a finished live block is parsed once; unfinished block over 20,000 characters stays plain text      |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | no new key; the image label uses chat.generatedImage, present in all 13; RTL block test             |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | docs are in the change; GitHub checks are read after the push                                       |
