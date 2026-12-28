# QA evidence - watchdog-own-label

Batch: watchdog-own-label
Date: 2026-12-28
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                   |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest src/own-pass: 2 files passed, including every forbidden kind and another address              |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit and oxlint clean; lint runs in the commit hook                                          |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | pure function that nothing imports yet; no route, UI, permission or runtime behaviour changed        |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | pure function that nothing imports yet; no route, UI, permission or runtime behaviour changed        |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_APPLICABLE | pure function that nothing imports yet; no route, UI, permission or runtime behaviour changed        |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | pure function that nothing imports yet; no route, UI, permission or runtime behaviour changed        |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | pure function that nothing imports yet; no route, UI, permission or runtime behaviour changed        |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_APPLICABLE | pure function that nothing imports yet; no route, UI, permission or runtime behaviour changed        |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | labels only inside window and scope; never changes severity or drops an event                        |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | pure function that nothing imports yet; no route, UI, permission or runtime behaviour changed        |
| L11  | Regression (neighbouring features still work)                           | PASS           | git status: new own-pass-label files and one doc sentence; no existing code touched                  |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | review found web attacks arrive as log events; any IP source now needs the pass address, with a test |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | pure function that nothing imports yet; no route, UI, permission or runtime behaviour changed        |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | pure function that nothing imports yet; no route, UI, permission or runtime behaviour changed        |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | service guide updated; GitHub checks are read after the push                                         |

## Findings

- Label rules are not wired into alerting yet.

## Open gaps

- L15: GitHub checks are read after the push.
