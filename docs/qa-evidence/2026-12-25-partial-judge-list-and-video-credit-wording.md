# QA evidence - partial-judge-list-and-video-credit-wording

Batch: partial-judge-list-and-video-credit-wording
Date: 2026-12-25
Commits: this commit
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                  |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | hook, component and wording tests; highlight and i18n tests of the frontend         |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | frontend: tsc and oxlint on the changed files                                       |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | No server code                                                                      |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS           | Headless, faked API: part fails, hint and Retry, list complete; 390 and 1440, en ar |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No running stack here                                                               |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No route or permission changed                                                      |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | Two widths and RTL walked; landscape not                                            |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | After deployment                                                                    |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | The hint shows only for a partly checked list                                       |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Credit holds take the monthly credit first, then bought credit                      |
| L11  | Regression (neighbouring features still work)                           | PASS           | Highlight tests of the frontend                                                     |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_APPLICABLE | Texts and one status line                                                           |
| L13  | Performance and accessibility                                           | PASS           | The line is a status region with a button                                           |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | Per-locale tests; Arabic walked right to left                                       |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Docs done; GitHub checks are read after the push                                    |

## Findings

A partly checked judge list showed fewer models with no word; video texts named the monthly credit only.

## Open gaps

L05, L07, L08, L15: the lead, after the deployment.
