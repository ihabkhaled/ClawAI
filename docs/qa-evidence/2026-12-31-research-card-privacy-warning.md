# QA evidence - research card privacy warning and secret-key detection

Batch: research-card-privacy-warning
Date: 2026-12-31
Commits: this commit
Verdict: PARTIAL

| Lane | What                             | Status         | Evidence or reason                                                                          |
| ---- | -------------------------------- | -------------- | ------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests       | PASS           | vitest run of the touched workspaces on the merged tree                                     |
| L02  | Typecheck, lint and build        | PASS           | commit hooks: lint and typecheck of the touched workspaces                                  |
| L03  | Manual API test                  | NOT_RUN        | no running stack in this session                                                            |
| L04  | Manual browser test              | NOT_RUN        | the patched screen was not opened in a browser                                              |
| L05  | Automation e2e                   | NOT_RUN        | no e2e run                                                                                  |
| L06  | RBAC across roles and plan tiers | NOT_APPLICABLE | no route, role or permission change                                                         |
| L07  | Device matrix                    | NOT_RUN        | needs a browser                                                                             |
| L08  | UAT                              | NOT_RUN        | needs a running stack                                                                       |
| L09  | Product verification             | PASS           | the described defects have unit tests on the fixed behaviour                                |
| L10  | Business verification            | NOT_APPLICABLE | no money or limit change                                                                    |
| L11  | Regression                       | PASS           | full frontend and research suites on the merged tree                                        |
| L12  | Security                         | PASS           | more secret-shaped keys are caught before research leaves the system; security:check 7 PASS |
| L13  | Performance and accessibility    | NOT_APPLICABLE | no load change                                                                              |
| L14  | i18n                             | NOT_APPLICABLE | no new locale keys beyond those in the patch                                                |
| L15  | Docs and GitHub gates            | PASS           | change record and this record                                                               |

## Findings

See the change record.

## Open gaps

- L03, L04, L05, L07, L08: the next live browser round.
