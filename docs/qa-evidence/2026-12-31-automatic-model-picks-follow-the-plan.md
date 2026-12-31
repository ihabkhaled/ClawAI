# QA evidence - automatic picture and file models follow the plan

Batch: automatic-model-picks-follow-the-plan
Date: 2026-12-31
Commits: this commit
Verdict: PARTIAL

| Lane | What                             | Status         | Evidence or reason                                                                                                                                                                                                                                                |
| ---- | -------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests       | PASS           | chat (chat-messages, file-turn) 14868 passed, 16 skipped, then its services and main specs again 3619; shared-entitlements 323; image 1344 passed, 2 skipped; routing (routing module) and file (image conversion, 39) passed; 0 failed                           |
| L02  | Typecheck, lint and build        | PASS           | typecheck of chat, image, routing and file clean; oxlint --quiet on changed files clean; no build run (GitHub CI)                                                                                                                                                 |
| L03  | Manual API test                  | NOT_RUN        | no call to a running stack                                                                                                                                                                                                                                        |
| L04  | Manual browser test              | NOT_APPLICABLE | no UI change                                                                                                                                                                                                                                                      |
| L05  | Automation e2e                   | NOT_RUN        | no e2e run                                                                                                                                                                                                                                                        |
| L06  | RBAC across roles and plan tiers | PASS           | specs only: free, starter, plus, pro and administrator; hidden, off-class, credit-opened and unpriced models                                                                                                                                                      |
| L07  | Device matrix                    | NOT_APPLICABLE | no UI change                                                                                                                                                                                                                                                      |
| L08  | UAT                              | NOT_RUN        | needs a real account of each plan                                                                                                                                                                                                                                 |
| L09  | Product verification             | PASS           | failing first: retry-alternate and image fallback, picture routes (8), file writers and picture follow-ups (9), picture tool on a failed lookup (2), plain retry (4)                                                                                              |
| L10  | Business verification            | PASS           | the price switch and the credit counting are unchanged                                                                                                                                                                                                            |
| L11  | Regression                       | PASS           | existing specs of the three services pass                                                                                                                                                                                                                         |
| L12  | Security                         | PASS           | the bypasses are closed by specs at the service entry; unreadable plan or class refuses; security:check 7 PASS, 0 FAIL, 0 SKIPPED; no live pentest                                                                                                                |
| L13  | Performance and accessibility    | NOT_RUN        | no load run                                                                                                                                                                                                                                                       |
| L14  | i18n                             | NOT_APPLICABLE | this change adds no user-facing text or locale key                                                                                                                                                                                                                |
| L15  | Docs and GitHub gates            | PASS           | docs shipped with the change; v1.367.5 is live: on 4984e95d2d CI, CodeQL, Lighthouse, Start check, ai-native-os and the wiki publish passed, and the production deploy (Release run 53040917904, commit 525321d134) finished with success on 2026-12-31 22:35 UTC |

## Findings

`POST /images/:id/retry-alternate`, automatic picture routes, image fallbacks and automatic file writers used a model without
asking the plan. So did the picture tool a chat model calls when the catalog or plan lookup failed, and a plain picture retry.
Read on production before the release (read only): every active plan is a cost-class plan, and the enabled `FILE_WRITER` list has
models in a class that all of them include. A security review of the commit found that a plan row refusing a model under one provider name was outvoted by its other name.
Failing first: 4 cases in image, 3 in chat; fixed by one shared rule. Not closed that day: routing gets no refusing rows of a cost-class
plan, so an automatic chat route could still pick such a model; no active plan on production had any row. Closed by
[2027-01-01-switched-off-models-never-picked](2027-01-01-switched-off-models-never-picked.md), which also found that switched-off rows never left auth-service.
HEIC, AVIF, TIFF and BMP conversion drops location data: tests added, no fix needed.

## Open gaps

- L03, L05, L08, L13: a call per plan on a running stack.
