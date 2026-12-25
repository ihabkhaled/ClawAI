# QA evidence - agent-service-start-repair

Batch: agent-service-start-repair
Date: 2026-12-25
Commits: (filled by the lead after committing)
Verdict: PARTIAL

| Lane | What                                                     | Status         | Evidence or reason                                                                                                                                               |
| ---- | -------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)      | PASS           | `app-di.spec.ts` builds the real AppModule. It failed before the repair with the same error as the deployment (PermissionGuard, argument 1) and passes after it. |
| L02  | Typecheck, lint and build (touched workspaces)           | PASS           | Commit and push hooks on the changed files.                                                                                                                      |
| L03  | Manual API test with the log line proving the branch ran | NOT_RUN        | The container start is checked before the push is let through; the settings routes are checked after the release.                                                |
| L04  | Manual browser test with screenshots                     | NOT_APPLICABLE | No screen changed.                                                                                                                                               |
| L05  | Automation e2e                                           | NOT_RUN        | No end-to-end script covers a service start.                                                                                                                     |
| L06  | RBAC across roles                                        | NOT_RUN        | After the release: an administrator can read the settings, a normal user is refused.                                                                             |
| L07  | Device matrix                                            | NOT_APPLICABLE | No UI change.                                                                                                                                                    |
| L08  | UAT                                                      | NOT_RUN        | After the release.                                                                                                                                               |
| L09  | Product verification                                     | NOT_RUN        | After the release.                                                                                                                                               |
| L10  | Business verification                                    | NOT_APPLICABLE | No price, limit or plan changed.                                                                                                                                 |
| L11  | Regression                                               | PASS           | No route gets a new global guard; only the settings routes use the permission check.                                                                             |
| L12  | Security                                                 | PASS           | Without the service token the lookup is refused and the guard denies (fails closed). No route was opened.                                                        |
| L13  | Performance and accessibility                            | NOT_APPLICABLE | One provider at start; no UI.                                                                                                                                    |
| L14  | i18n                                                     | NOT_APPLICABLE | No text changed.                                                                                                                                                 |
| L15  | Docs, knowledge delta and GitHub gates read              | NOT_RUN        | Docs updated; GitHub is read after the push.                                                                                                                     |

## Findings

- A new settings module used `PermissionGuard`, but agent-service never registered `EntitlementsModule`. Typecheck, unit
  tests and CI were green; the service could not start. The deployment noticed it and put the previous images back.
- No test built the whole AppModule of agent-service. Now one does.

## Open gaps

- L03, L06, L08, L09, L15: the lead, after the push and the release.
- Other services without such a start test get one in a separate change.
