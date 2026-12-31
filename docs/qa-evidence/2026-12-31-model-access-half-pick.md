# QA evidence - model-access-half-pick

Batch: model-access-half-pick
Date: 2026-12-31
Commits: the commit that adds this record
Verdict: PARTIAL

| Lane | What                                                                    | Status  | Evidence or reason                                                                                   |
| ---- | ----------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | chat-messages 10005 passed in a copy (1 nginx spec needs the real tree, passes there); web chat 1942 |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN | typecheck only in a copy: web clean, chat errors only in specs needing uncopied files; no build      |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN | no running stack; the real gate and send-path methods were called with mocks                         |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN | no stack                                                                                             |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | no e2e spec covers this rule                                                                         |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS    | 176 cases: every seeded plan and admin, with and without credit, boundary amounts                    |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | no layout change; not looked at in a browser                                                         |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN | no stack                                                                                             |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS    | a hidden model is not listed and is refused                                                          |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS    | no price, hold or charge changed                                                                     |
| L11  | Regression (neighbouring features still work)                           | PASS    | the suites in L01                                                                                    |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN | the bypass is closed and tested; security:check not run                                              |
| L13  | Performance and accessibility                                           | NOT_RUN | not measured                                                                                         |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | no new text; the refusal reuses an existing code                                                     |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN | ADR-350 and chat guide updated; not pushed                                                           |
