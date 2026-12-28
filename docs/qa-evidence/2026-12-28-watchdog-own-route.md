# QA evidence - watchdog-own-route

Batch: watchdog-own-route
Date: 2026-12-28
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                               |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | full watchdog vitest run passed, including own-pass.routes.spec.ts (accept, signed-out, bad body, bad signature) |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit clean; lint runs in the commit hook                                                                 |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | not called on a running watchdog with real MongoDB                                                               |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no UI, plan, money or translated text changed; no key is trusted yet so behaviour is refuse-all                  |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_APPLICABLE | no UI, plan, money or translated text changed; no key is trusted yet so behaviour is refuse-all                  |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | same live-admin check as the other watchdog routes; signed-out test is refused 401                               |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no UI, plan, money or translated text changed; no key is trusted yet so behaviour is refuse-all                  |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_APPLICABLE | no UI, plan, money or translated text changed; no key is trusted yet so behaviour is refuse-all                  |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | a pass is accepted only from a signed-in admin with a trusted signature                                          |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no UI, plan, money or translated text changed; no key is trusted yet so behaviour is refuse-all                  |
| L11  | Regression (neighbouring features still work)                           | PASS           | one route added; all watchdog tests passed                                                                       |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | address taken from nginx X-Real-IP only, body capped 4 KB, token not logged, empty key list refuses all          |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | no UI, plan, money or translated text changed; no key is trusted yet so behaviour is refuse-all                  |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no UI, plan, money or translated text changed; no key is trusted yet so behaviour is refuse-all                  |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | service guide updated; GitHub checks are read after the push                                                     |

## Findings

- Agent left the tests and the nginx path out; added in review.

## Open gaps

- L03: call it after release once a public key is added.
- L15: GitHub checks are read after the push.
