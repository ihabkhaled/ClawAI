# QA evidence - highlight-judge-list-outage

Batch: highlight-judge-list-outage
Date: 2026-12-25
Commits: this commit
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                             |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | frontend highlight tests 1044 passed; live highlights 3740 passed, 211 skipped |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc and oxlint in both workspaces, shared packages rebuilt                     |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | No running stack with connector-service stopped here                           |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | The component test covers the error state                                      |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No running stack here                                                          |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No route or permission changed                                                 |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout changed                                                              |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | After deployment                                                               |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | One failed part keeps the rest; no empty-list text under the error             |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | No price or limit changed; an unchecked model is still refused                 |
| L11  | Regression (neighbouring features still work)                           | PASS           | All highlight tests of both workspaces                                         |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Still fails closed: a model without an answer is never offered                 |
| L13  | Performance and accessibility                                           | PASS           | At most one extra request for each failed part                                 |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No new text: the new code uses the existing model-unavailable message          |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Docs done; GitHub checks are read after the push                               |

## Findings

One failed request of 200 models emptied the whole judge list, and our own outage was a 422.

## Open gaps

L03, L04, L05, L08, L15: the lead, after the deployment.
