# QA evidence - hide-run-tool-rows

Batch: hide-run-tool-rows
Date: 2026-12-29
Commits: (fill in after committing)
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                     |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest, 6 specs (hooks and utility): 51 passed                                                         |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | claw-frontend tsc --noEmit clean; oxlint on changed files; no local build                              |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | web-only change; the API that marks the rows is unchanged                                              |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | no run thread was reopened in a browser                                                                |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec was run                                                                                    |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | display filter only; no access path changed                                                            |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | rows are left out; no layout changed                                                                   |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | not walked on a deployed build                                                                         |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | tests: hidden rows left out, all-hidden page fetches the next, hidden newest row starts no spinner     |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, limit or claim changes                                                                       |
| L11  | Regression (neighbouring features still work)                           | PASS           | existing thread-detail, controller and pagination specs pass                                           |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | security:check 7 PASS 0 FAIL; no new input; hiding is display only, the rows are still the owner's own |
| L13  | Performance and accessibility                                           | NOT_RUN        | one check per row; not measured                                                                        |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user text added                                                                                     |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | service guide and parity map updated; GitHub checks read after the push                                |

## Findings

- The web transcript showed coding-agent tool rows that chat-service had marked as hidden.
- ClawAI (DeepSeek v4.1 Flash) wrote no code for this: its create calls failed twice, so Claude wrote the change.

## Open gaps

- Not verified in a browser or on production.
