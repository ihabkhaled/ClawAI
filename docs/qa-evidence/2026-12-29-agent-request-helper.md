# QA evidence - agent-request-helper

Batch: agent-request-helper
Date: 2026-12-29
Commits: (fill in after committing)
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                        |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest: helper manager and loop wiring specs 12 passed                                    |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | claw-chat-service tsc --noEmit clean; oxlint on changed files                             |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no running stack was called                                                               |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | not deployed                                                                              |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec was run                                                                       |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN        | same for every plan; not walked with real accounts                                        |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen layout changed                                                                  |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | not walked on a deployed build                                                            |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | unit tests: off, blank, timeout, error and bad JSON leave the run unchanged               |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | platform-paid planner call, as the owner chose; three admin settings; tunables:check      |
| L11  | Regression (neighbouring features still work)                           | PASS           | vitest runtime-v2, module and settings specs pass                                         |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | security:check 0 FAIL; request text delimited, output is data only; local-only scope kept |
| L13  | Performance and accessibility                                           | NOT_RUN        | adds one small model call, bounded by the timeout setting; no load measurement            |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | three settings in 13 locales; registry-setting text tests pass                            |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | service guide and settings doc updated; GitHub checks not read yet                        |

## Findings

- Short or mixed-language requests reached the coding model with no restatement of what was asked.

## Open gaps

- Not verified live: no run with a real model has shown the notes or their effect.
