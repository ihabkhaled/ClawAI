# QA evidence - entitlement-read-address

Batch: entitlement-read-address
Date: 2026-12-25
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                  |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest: auth entitlement specs, 27 files, 255 passed; the address assertion and 6 plan cases failed first                                           |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | auth build, tsc --noEmit, oxlint on the changed module (1 older warning in an untouched spec), prettier: clean                                      |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | real auth and payment on throwaway databases, event published by hand: paid customer applied, granted plan kept (dropped without the second change) |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | service-to-service read with no screen                                                                                                              |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_APPLICABLE | no end-to-end spec covers this consumer                                                                                                             |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no user route or permission changes                                                                                                                 |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | the change has no screen or layout to check                                                                                                         |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | the owner has not walked it; nothing visible to a user                                                                                              |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | the read returns payment's answer; a not-paid answer ends only the plan that subscription bought                                                    |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | a granted plan, a trial and a paid plan payment has no record of stay; an ended subscription still ends its own plan                                |
| L11  | Regression (neighbouring features still work)                           | PASS           | all entitlement specs of the auth service passed                                                                                                    |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | same service token and checks on the answer; the change only narrows what a revocation may touch                                                    |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | one request, unchanged in size and frequency; no screen                                                                                             |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | the change adds or edits no text a user reads                                                                                                       |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | docs updated here; GitHub gates are read by whoever lands it                                                                                        |

## Findings

- One internal read used an address the other service does not serve. Fixed; the spec now asserts the whole address.
- Nothing publishes the event that starts this read, so no automatic flow depended on it.
- Once the read worked, a not-paid answer would have replaced a plan payment never sold. Now it cannot.
- Open, not changed here: a paid answer still replaces a granted plan, as ordinary billing events do.

## Open gaps

- L08: the owner, if wanted.
- L15: the lead when landing.
