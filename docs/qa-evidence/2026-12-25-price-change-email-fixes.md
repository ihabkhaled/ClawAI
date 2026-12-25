# QA evidence - price-change-email-fixes

Batch: price-change-email-fixes
Date: 2026-12-25
Commits: (fill in after committing)
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                 |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | red first (38 failed), then vitest price-change-notice, user-erasure, tunable-settings on real PostgreSQL 16: 19 files, 227 passed |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | auth tsc 0, oxlint and prettier on the changed folders, hooks of the rehearsal commit                                              |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | the service was not booted again for this follow-up                                                                                |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no screen is added or changed                                                                                                      |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no committed e2e spec covers this module                                                                                           |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no route, role or permission changes; two read-only fields are added to an admin answer                                            |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen; the mail was not opened in a mail client                                                                                |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | the owner has not read the mail                                                                                                    |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | specs: stop after refusals, spaced retries, republished price retried, stuck reported not resent, notTold counted                  |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | every language says another currency is charged converted at that day's rate (render spec, 13 locales)                             |
| L11  | Regression (neighbouring features still work)                           | PASS           | user-erasure and tunable-settings specs inside the L01 run                                                                         |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN        | security:check not run on this follow-up; no new input, route or secret                                                            |
| L13  | Performance and accessibility                                           | NOT_RUN        | the status read now pages every running bought term; not load tested                                                               |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | the new sentence in 13 copies; no native-speaker review                                                                            |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | documents updated; nothing is pushed                                                                                               |

## Findings

- Review w6 F1, F2 and F3 fixed. The new settings have no translated label on the admin screen: the backend
  English description is shown, as for the four earlier ones.

## Open gaps

- L03, L05, L08, L12, L13: QA team before the setting is switched on. L15: the window that lands it.

Security check, the four parts the container skipped (no osv-scanner, no gh), run on the Windows host 2026-12-25: osv-scanner on package-lock.json no issues (1576 packages); open code-scanning, Dependabot and secret-scanning alerts on the remote 0, 0, 0. Those alerts describe pushed code; this change is scanned by CI on push.
