# QA evidence - newest server changes, bugs found by testing

Batch: newest-server-test-fixes
Date: 2026-12-31
Commits: this commit
Verdict: PARTIAL

| Lane | What                             | Status         | Evidence or reason                                                                                                     |
| ---- | -------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests       | PASS           | vitest of the touched workspaces on the merged tree                                                                    |
| L02  | Typecheck, lint and build        | PASS           | commit hooks: lint and typecheck of the touched workspaces                                                             |
| L03  | Manual API test                  | NOT_RUN        | no running stack in this session                                                                                       |
| L04  | Manual browser test              | NOT_RUN        | merged tree not opened in a browser                                                                                    |
| L05  | Automation e2e                   | NOT_RUN        | no e2e run                                                                                                             |
| L06  | RBAC across roles and plan tiers | NOT_APPLICABLE | no role or permission rule changes                                                                                     |
| L07  | Device matrix                    | NOT_RUN        | needs a browser                                                                                                        |
| L08  | UAT                              | NOT_RUN        | needs a running stack                                                                                                  |
| L09  | Product verification             | PASS           | each fixed bug has a unit test on the fixed behaviour                                                                  |
| L10  | Business verification            | NOT_APPLICABLE | no price or limit of money changes                                                                                     |
| L11  | Regression                       | PASS           | full workspace suites on the merged tree                                                                               |
| L12  | Security                         | PASS           | a suspended or banned owner no longer has public chat shares; redirect and trailing dot no longer pass the stock block |
| L13  | Performance and accessibility    | NOT_RUN        | no load run                                                                                                            |
| L14  | i18n                             | NOT_APPLICABLE | no new user-facing text in this change                                                                                 |
| L15  | Docs and GitHub gates            | PASS           | change record, guides and this record                                                                                  |

## Findings

See the change record.

## Open gaps

- L03, L04, L05, L07, L08, L13: the next live round.
