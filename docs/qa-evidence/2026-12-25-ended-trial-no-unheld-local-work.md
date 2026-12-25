# QA evidence - ended-trial-no-unheld-local-work

Batch: image-service and file-service - an ended trial on bought credit reaches no local picture or speech server
Date: 2026-12-25
Commits: (fill in after committing)
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                     |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Red first (picture 2, transcription 3 failing). Then vitest image-service and file-service, all test files passed      |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit clean in image-service and file-service; lint through the commit hooks                                    |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | No local image or speech server exists in the test stack or in production; the branch is proven by the unit tests only |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changed; the refusal uses the code the app already translates                                                |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No e2e spec covers an ended trial                                                                                      |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | Ended trial refused, live account still served; administrators pass the same entitlements read as before               |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No frontend change                                                                                                     |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Charging is off in production and no local server is deployed                                                          |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Refused, not charged, as chat does; a held cloud vendor still serves the same request                                  |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | No call without a hold for an ended trial on either path; the guides say so                                            |
| L11  | Regression (neighbouring features still work)                           | PASS           | Full image-service and file-service test runs passed; one cancel test now waits for the added plan read                |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | The user id is the one the job already carries; an unreadable account service refuses the local call                   |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | One extra entitlements read, only before a call on our own servers; no interface change                                |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No new text                                                                                                            |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Image, file and chat guides updated; not pushed, so no GitHub run yet                                                  |

## Findings

1. A walk with a held cloud vendor and the local container keeps the vendor and drops the container.

## Open gaps

L03, L05, L08 need a local server or charging on. L15 after the push.
