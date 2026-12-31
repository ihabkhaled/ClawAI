# QA evidence - deep-research-choices-on-every-send

Batch: deep-research-choices-on-every-send
Date: 2026-12-31
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                       |
| ---- | ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest: frontend 230 files 7224 passed (deep-research composer compare orchestration thread-data i18n locale); research-service 1273 passed, 148 skipped (database); chat-service 860 passed, 10 skipped |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN        | `tsc --noEmit` and oxlint on changed files clean in chat, research and frontend; build not run                                                                                                           |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no running stack; the internal start is covered by its schema and mapping spec                                                                                                                           |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | no browser run; the fields were not seen inside the composer popover                                                                                                                                     |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no Playwright spec run or added                                                                                                                                                                          |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no permission or plan rule changes; the fields only show where the Deep research entry already does                                                                                                      |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN        | no screen run; the language list in the narrow popover needs a look                                                                                                                                      |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs a running stack                                                                                                                                                                                    |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | specs: composer panel, suggestion card, surface send, ten DTO bodies, surface start, research internal start                                                                                             |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | no price or limit changes; the existing hint already says same spending limit, no surcharge                                                                                                              |
| L11  | Regression (neighbouring features still work)                           | PASS           | the runs in L01; automatic sends no new field                                                                                                                                                            |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | security:check 7 PASS 0 FAIL 0 SKIPPED; enum, ISO date and length checks in both services; no new upload path                                                                                            |
| L13  | Performance and accessibility                                           | NOT_RUN        | no accessibility or performance run                                                                                                                                                                      |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | one new string, 13 locales, typed; the other words are the start card keys; no human review of translations                                                                                              |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | change record, frontend and research guides, parity map updated; knowledge:generate and GitHub checks happen at landing                                                                                  |

## Findings

- research-service's strict internal start did not name the language and date fields, so passing them from chat alone would have been refused. Added.

## Open gaps

- L02, L03, L04, L05, L07, L08, L13, L15: at landing (browser check and lead).
