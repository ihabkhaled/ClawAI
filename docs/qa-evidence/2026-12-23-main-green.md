# QA evidence - main-green

Batch: main-green
Date: 2026-12-23
Commits: this commit
Verdict: PARTIAL

Two checks were red on main after the incident intake landed, so no release could run: the watchdog did not know the new
nginx request limit, and CodeQL flagged the body size check.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                   |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Linux checkout of main plus this change: watchdog 3,199 passed with the two new route cases, incident-service 679 passed in 39 files. The zone test failed on main before the change |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc clean in both services; oxlint 0 warnings, 0 errors on the changed files                                                                                                         |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | The incident service is switched off in production (`CLAW_INCIDENT_SERVICE`), so there is no route to call                                                                           |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changed                                                                                                                                                                    |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | The incident-service suite drives the intake controller and the oversized-body refusal                                                                                               |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No permission or plan changed                                                                                                                                                        |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout changed                                                                                                                                                                    |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | The intake is off by default and not deployed yet                                                                                                                                    |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | A 429 on the reports route is now counted under its own name instead of the general one                                                                                              |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | No limit value changed: the same 256 KB cap and the same nginx rate                                                                                                                  |
| L11  | Regression (neighbouring features still work)                           | PASS           | The other routes in the budget list keep their match; the whole suites of both services pass                                                                                         |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | CodeQL 2.27.7 run locally on the same partition GitHub uses: 1 blocking finding before the change, 0 after. The 256 KB refusal is unchanged and tested                               |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | One property read and one list entry                                                                                                                                                 |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No text on a screen changed                                                                                                                                                          |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | Read on GitHub: the failing watchdog job and CodeQL alert 144 on main. Docs: watchdog service guide, incident-service notes                                                          |

## Findings

- **The body check was already safe.** `readRawBody` returns only a `Buffer`, so the CodeQL finding was a false positive. For a
  `Buffer`, `byteLength` and `length` are the same number; `byteLength` also says what is measured.
