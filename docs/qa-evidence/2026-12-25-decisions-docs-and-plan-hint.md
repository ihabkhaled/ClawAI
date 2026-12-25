# QA evidence - decisions-docs-and-plan-hint

Batch: decisions-docs-and-plan-hint
Date: 2026-12-25
Commits: this commit
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                          |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | chat-service: media-plan-hint.spec.ts and video-tool-path.spec.ts           |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | chat-service: tsc and oxlint on the changed files, and the commit hooks     |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | No running stack with a video vendor here                                   |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changed                                                           |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | The e2e specs script the model answer and would not read the hint           |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No route or permission changed                                              |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout changed                                                           |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Needs a Free account with credit after deployment                           |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | The hint and two documents no longer read as if credit unlocks filmed clips |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Matches batch r15: filmed video needs a paid plan                           |
| L11  | Regression (neighbouring features still work)                           | PASS           | Commit hooks run the related specs                                          |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_APPLICABLE | A fixed text given to the model; no input or route                          |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | One constant                                                                |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | The hint is read by the model, not shown to the user                        |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Docs done; GitHub checks are read after the push                            |

## Findings

Two documents and one model hint still read as if credit unlocks filmed clips.

## Open gaps

L03, L05, L08, L15: the lead, after the deployment.
