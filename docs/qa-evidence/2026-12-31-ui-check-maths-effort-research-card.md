# QA evidence - public maths, effort tick and refused research card

Batch: ui-check-maths-effort-research-card
Date: 2026-12-31
Commits: this commit
Verdict: PARTIAL

| Lane | What                             | Status         | Evidence or reason                                                                                   |
| ---- | -------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests       | PASS           | vitest: lib/markdown, chat-shares, effort menu, research/deep 271 passed                             |
| L02  | Typecheck, lint and build        | PASS           | tsc, oxlint and prettier clean on the changed files; no production build run                         |
| L03  | Manual API test                  | NOT_APPLICABLE | no route or payload change                                                                           |
| L04  | Manual browser test              | PASS           | headless Chromium on the local stack, fake provider: all four fixes seen                             |
| L05  | Automation e2e                   | NOT_RUN        | no e2e run                                                                                           |
| L06  | RBAC across roles and plan tiers | PASS           | Starter sees the plan limit on the card; no rule changed                                             |
| L07  | Device matrix                    | NOT_RUN        | only 1280px and 390px in Chromium                                                                    |
| L08  | UAT                              | NOT_RUN        | owner has not seen it                                                                                |
| L09  | Product verification             | PASS           | the four described defects no longer reproduce                                                       |
| L10  | Business verification            | NOT_APPLICABLE | no money or limit change                                                                             |
| L11  | Regression                       | NOT_RUN        | full frontend suite to run in CI                                                                     |
| L12  | Security                         | PASS           | public maths: trust false, no link or image made, capped per message; security:check left to landing |
| L13  | Performance and accessibility    | NOT_RUN        | bundle size and server render time not measured                                                      |
| L14  | i18n                             | PASS           | no new strings; maths checked inside an Arabic sentence                                              |
| L15  | Docs and GitHub gates            | NOT_RUN        | change record and frontend notes written; CI runs after landing                                      |

## Findings

See the change record.

## Open gaps

- L05, L07, L08, L11, L13, L15.
