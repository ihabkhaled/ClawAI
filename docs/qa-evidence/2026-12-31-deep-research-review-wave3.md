# QA evidence - deep research review fixes (wave 3)

Batch: deep-research-review-wave3
Date: 2026-12-31
Commits: this commit
Verdict: PARTIAL

| Lane | What                             | Status         | Evidence or reason                                                                                                   |
| ---- | -------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests       | PASS           | vitest run of research, chat, auth, connector and frontend on the merged tree; payment plan-catalog in the patch run |
| L02  | Typecheck, lint and build        | PASS           | commit hooks: lint and typecheck of the touched workspaces                                                           |
| L03  | Manual API test                  | NOT_RUN        | no running stack in this session                                                                                     |
| L04  | Manual browser test              | NOT_RUN        | no running stack in this session                                                                                     |
| L05  | Automation e2e                   | NOT_RUN        | no e2e run                                                                                                           |
| L06  | RBAC across roles and plan tiers | NOT_APPLICABLE | no route, role or permission change                                                                                  |
| L07  | Device matrix                    | NOT_APPLICABLE | no layout change                                                                                                     |
| L08  | UAT                              | NOT_RUN        | needs a live research job                                                                                            |
| L09  | Product verification             | PASS           | each fixed finding marked proved in the review has a test that failed before and passes now                          |
| L10  | Business verification            | PASS           | review found no way to charge a user wrongly; no price or limit of money changes                                     |
| L11  | Regression                       | PASS           | full research, chat, auth and frontend suites on the merged tree                                                     |
| L12  | Security                         | PASS           | page text can no longer imitate source marks; security:check 7 PASS                                                  |
| L13  | Performance and accessibility    | NOT_APPLICABLE | no UI or load change                                                                                                 |
| L14  | i18n                             | NOT_APPLICABLE | no new user text                                                                                                     |
| L15  | Docs and GitHub gates            | PASS           | change record, research service guide and this record                                                                |

## Findings

See the change record. The lease finding stays open.

## Open gaps

- L03, L04, L05, L08: a live research round, before the price switch.
