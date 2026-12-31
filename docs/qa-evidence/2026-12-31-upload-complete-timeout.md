# QA evidence - chunked upload complete timeout

Batch: upload-complete-timeout
Date: 2026-12-31
Commits: this commit
Verdict: PARTIAL

| Lane | What                             | Status         | Evidence or reason                                                                           |
| ---- | -------------------------------- | -------------- | -------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests       | PASS           | `node --test tools/__tests__/*nginx*`: 117 passed in the patch run; rerun on the merged tree |
| L02  | Typecheck, lint and build        | PASS           | prettier on the test; no TypeScript change                                                   |
| L03  | Manual API test                  | NOT_RUN        | no real upload through the edge                                                              |
| L04  | Manual browser test              | NOT_APPLICABLE | no UI change                                                                                 |
| L05  | Automation e2e                   | NOT_RUN        | no upload e2e run                                                                            |
| L06  | RBAC across roles and plan tiers | NOT_APPLICABLE | no authorization change                                                                      |
| L07  | Device matrix                    | NOT_APPLICABLE | no UI change                                                                                 |
| L08  | UAT                              | NOT_RUN        | needs a large real upload                                                                    |
| L09  | Product verification             | PASS           | guard test failed before the change: both edges now read at least 210 s                      |
| L10  | Business verification            | NOT_APPLICABLE | no money or limit of money                                                                   |
| L11  | Regression                       | PASS           | `nginx -t` on both configs in a container (patch run, 17 pass)                               |
| L12  | Security                         | PASS           | same upstream and limits; only the read timeout of one route changes                         |
| L13  | Performance and accessibility    | NOT_RUN        | no load run                                                                                  |
| L14  | i18n                             | NOT_APPLICABLE | this change adds no user-facing text or locale key                                           |
| L15  | Docs and GitHub gates            | PASS           | nginx reference, change record and this record                                               |

## Findings

The server read timeout was shorter than the client's wait. A client that gives up still leaves a stored file.

## Open gaps

- L03, L05, L08, L13: a real large upload after deploy.
