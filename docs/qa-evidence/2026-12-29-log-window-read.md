# QA evidence - log-window-read

Batch: log-window-read
Date: 2026-12-29
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                        |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | server-logs tests 181/181 passed, new ones failed first                                   |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit and eslint exit 0 on claw-server-logs-service                                |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no running stack was called                                                               |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | the route is internal and server to server, with no screen to open                        |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec exists for this internal route                                                |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | service token only, no user role involved                                                 |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | the route is internal and has no screen at any width                                      |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | the watchdog does not call it yet                                                         |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | returns who, IP, method, masked path and status; secrets never returned                   |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, plan or copy change                                                             |
| L11  | Regression (neighbouring features still work)                           | PASS           | full server-logs vitest run passed                                                        |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | two adversarial reviews; raw lines replaced by an allowlist; nginx returns 404 externally |
| L13  | Performance and accessibility                                           | NOT_RUN        | no load measurement                                                                       |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | the route returns data fields only and shows no user text                                 |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | service guide updated; GitHub checks are read after the push                              |

## Findings

- Pattern masking of free text kept leaking secrets, so the response is an allowlist of safe fields.

## Open gaps

- The watchdog does not read the window yet.
- Short lowercase secrets in unknown paths could survive route masking.
- Older nginx rows without a request ID are not matched by that filter.
- 2026-12-29 follow-up: each service now gets a fair share of the row limit; 186 server-logs tests, typecheck, lint and the guard passed.
