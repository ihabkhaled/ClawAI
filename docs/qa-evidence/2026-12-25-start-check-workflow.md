# QA evidence - start-check-workflow

Batch: start-check-workflow
Date: 2026-12-25
Commits: (filled by the lead after committing)
Verdict: PARTIAL

| Lane | What                                                     | Status         | Evidence or reason                                                                                                                                                            |
| ---- | -------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)      | PASS           | `node --test` on the selection, start-check, gate registry, CI parity, job boundary and ai-native workflow tests: all pass, 0 fail.                                           |
| L02  | Typecheck, lint and build (touched workspaces)           | PASS           | `lint-files --max-warnings 0`, prettier, and actionlint 1.7.7 (container, with shellcheck) on `start-check.yml`: clean.                                                       |
| L03  | Manual API test with the log line proving the branch ran | NOT_RUN        | The workflow has not run on GitHub yet. The script it calls was run locally.                                                                                                  |
| L04  | Manual browser test with screenshots                     | NOT_APPLICABLE | No screen changed.                                                                                                                                                            |
| L05  | Automation e2e                                           | NOT_RUN        | The workflow has not run on GitHub yet.                                                                                                                                       |
| L06  | RBAC across roles                                        | NOT_APPLICABLE | No route or permission changed.                                                                                                                                               |
| L07  | Device matrix                                            | NOT_APPLICABLE | No UI change.                                                                                                                                                                 |
| L08  | UAT                                                      | NOT_APPLICABLE | Nothing a product user touches.                                                                                                                                               |
| L09  | Product verification                                     | NOT_RUN        | A warning on a real run is seen only after the push.                                                                                                                          |
| L10  | Business verification                                    | NOT_APPLICABLE | No price, limit or plan changed.                                                                                                                                              |
| L11  | Regression                                               | PASS           | `ci.yml` and `release.yml` are not changed by this batch; no required job waits for the new workflow.                                                                         |
| L12  | Security                                                 | PASS           | `contents: read`, no repository secret, no pull request trigger, checkout keeps no credential, event values passed through `env`, commit ids validated before git reads them. |
| L13  | Performance and accessibility                            | NOT_APPLICABLE | Not part of the product.                                                                                                                                                      |
| L14  | i18n                                                     | NOT_APPLICABLE | No product text changed.                                                                                                                                                      |
| L15  | Docs, knowledge delta and GitHub gates read              | NOT_RUN        | Docs updated; GitHub is read by the lead after the push.                                                                                                                      |

## Findings

- A shadow database variable got the same throwaway database as the real one, so `prisma migrate deploy` failed. The
  script now never fills a shadow or test database.

## Open gaps

- L03, L05, L09, L15: the lead, after the push (start it once by hand: `workflow_dispatch`).
- Certificate file permissions on a Linux runner are unproven.
- The highlight worker is not started: it cannot run without live-service.
- Local runs on the main folder: every other service image passed; payment-service did not build (unfinished refund
  work of another session), so its start is unproven.
