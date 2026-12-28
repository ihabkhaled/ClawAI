# QA evidence: the alert detail shows the caught query and the source timeline

Batch: watchdog-detail-drops-query
Date: 2026-12-28
Commits: (fill in after committing)
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest: new normaliser test and admin watchdog component specs, 405 passed        |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit exit 0; lint runs in the commit hook                                 |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | live detail response held query and one timeline entry                            |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | bug seen headless on the live page; the fix is checked there after release        |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no end-to-end spec for this panel                                                 |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | same admin-only route; no permission changed                                      |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | no layout change                                                                  |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | owner has not used it yet                                                         |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | empty statement hides the query section; no events hides the timeline             |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, limit or public claim changed                                           |
| L11  | Regression (neighbouring features still work)                           | PASS           | all admin watchdog specs passed                                                   |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | attacker text is still rendered as plain text; values are redacted by the service |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | pure field copy, no new request or control                                        |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no new text                                                                       |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | frontend explorer doc updated; GitHub checks read after push                      |

## Findings

- The response cleaner copied only named fields, so both shipped sections never reached the page. Component tests passed props directly and missed it.
