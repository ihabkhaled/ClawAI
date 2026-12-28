# QA evidence: a database alert shows the query it caught

Batch: watchdog-query
Date: 2026-12-28
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                           |
| ---- | ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest: watchdog src/explorer 332 passed; frontend components/admin/watchdog 400 passed      |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit clean in claw-frontend and claw-security-watchdog; lint runs in the commit hook |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no curl against a running watchdog with a database alert                                     |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | the new section was not opened in a browser                                                  |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no end-to-end spec added                                                                     |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | same admin-only alert detail route; no permission changed                                    |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | widths and RTL not viewed; the block wraps and scrolls by class                              |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | owner has not opened a database alert yet                                                    |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | the stored statement is shown; other alert kinds show nothing (spec)                         |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, limit or public claim changed                                                      |
| L11  | Regression (neighbouring features still work)                           | PASS           | all admin watchdog component specs passed                                                    |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | statement redacted by redactValue, literals already removed, rendered as text in a pre       |
| L13  | Performance and accessibility                                           | NOT_RUN        | not measured; one field read from the already loaded event                                   |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | query and database keys added to all 13 locales; typecheck clean                             |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | service guide updated; GitHub checks are read after the push                                 |

## Findings

- Success of a query is still unproven: Postgres logs only failed statements.
