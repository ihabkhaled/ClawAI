# QA evidence: an alert shows everything seen from its source

Batch: watchdog-source-timeline
Date: 2026-12-28
Commits: (fill in after committing)
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                     |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest: watchdog src/explorer 335 passed; frontend watchdog components and translation spec 455 passed |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit clean in both workspaces; lint runs in the commit hook                                    |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no curl against a running watchdog                                                                     |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | the timeline was not opened in a browser                                                               |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no end-to-end spec added                                                                               |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | same admin-only alert detail route; no permission changed                                              |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | widths and RTL not viewed; lines wrap by class                                                         |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | owner has not used it yet                                                                              |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | newest 50 events of the source in 24 h, shown oldest first; hidden when empty                          |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, limit or public claim changed                                                                |
| L11  | Regression (neighbouring features still work)                           | PASS           | all admin watchdog specs passed                                                                        |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | entries redacted by redactValue (spec), rendered as text; source filter is from the stored alert       |
| L13  | Performance and accessibility                                           | NOT_RUN        | one extra capped query per detail open, not measured                                                   |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | timeline key in all 13 locales; translation spec passed                                                |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | service and frontend docs updated; GitHub checks read after push                                       |

## Findings

- The timeline holds what watchers recorded, not every raw service log line.
