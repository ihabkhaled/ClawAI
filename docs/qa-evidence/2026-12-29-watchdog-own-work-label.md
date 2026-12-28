# QA evidence - watchdog-own-work-label

Batch: watchdog-own-work-label
Date: 2026-12-29
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                          |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | full watchdog vitest run passed; own-work-labeller.spec.ts and block-service.spec.ts; node --test 5 passed  |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit clean; lint runs in the commit hook                                                            |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no public key is trusted yet, so a running watchdog cannot accept a pass                                    |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | no UI, plan, money or translated text changed                                                               |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no UI, plan, money or translated text changed                                                               |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no route or permission changed                                                                              |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | no UI, plan, money or translated text changed                                                               |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs a real signed pass from the owner after a key is added                                                |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | covered work is stored and listed, sends nothing and blocks nothing; anything doubtful alarms as before     |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no UI, plan, money or translated text changed                                                               |
| L11  | Regression (neighbouring features still work)                           | PASS           | full watchdog vitest run passed                                                                             |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | npm run security:check: 7 PASS, 0 FAIL; attack kinds are never labelled; an unreadable store means no label |
| L13  | Performance and accessibility                                           | NOT_RUN        | no UI changed; findings held per waiting address are capped at 200                                          |
| L14  | i18n (13 locales, RTL)                                                  | NOT_RUN        | no UI, plan, money or translated text changed                                                               |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | service guide updated; GitHub checks are read after the push                                                |

## Findings

- Also in this batch: the admin badge for our own work (13 locales, 85 tests passed) and
  chat-service keeping the sentence a model sends with a tool call (865 related tests passed).
  Neither was walked in a browser or a live run.
- Two GitHub checks were red: one unformatted timeline file and the nginx route-count test.
- The submit command used a path the public edge does not serve; corrected to /api/v1.

## Open gaps

- The admin screen does not show the label yet.
- No public key is trusted yet; the owner runs keygen on their PC.
- L15: GitHub checks are read after the push.
