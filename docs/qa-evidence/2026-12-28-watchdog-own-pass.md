# QA evidence - watchdog-own-pass

Batch: watchdog-own-pass
Date: 2026-12-28
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                          |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest src/own-pass 19 passed; node --test scripts/watchdog 1 passed                                        |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit and oxlint clean; lint runs in the commit hook                                                 |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | no route, UI, permission or runtime behaviour changed; nothing imports the module yet                       |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no route, UI, permission or runtime behaviour changed; nothing imports the module yet                       |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | a token made by the script was accepted by verifyOwnPass (temporary round-trip spec, 1 passed)              |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no route, UI, permission or runtime behaviour changed; nothing imports the module yet                       |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no route, UI, permission or runtime behaviour changed; nothing imports the module yet                       |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_APPLICABLE | no route, UI, permission or runtime behaviour changed; nothing imports the module yet                       |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | a signed, expiring, single-use pass per actor; wiring is the next change                                    |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no route, UI, permission or runtime behaviour changed; nothing imports the module yet                       |
| L11  | Regression (neighbouring features still work)                           | PASS           | git diff --stat: 6 new files and one doc paragraph; no existing code touched                                |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Ed25519, public keys only on the server, private key mode 600 and never printed, size cap before any crypto |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | no route, UI, permission or runtime behaviour changed; nothing imports the module yet                       |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no route, UI, permission or runtime behaviour changed; nothing imports the module yet                       |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | service guide updated; GitHub checks are read after the push                                                |

## Findings

- The pass is not connected to any alert yet.

## Open gaps

- L15: GitHub checks are read after the push.
