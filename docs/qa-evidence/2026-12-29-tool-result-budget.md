# QA evidence - tool-result-budget

Batch: tool-result-budget
Date: 2026-12-29
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                  |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest context-assembly-tool-result-budget: 2 tests passed (new spec); runtime-v2-transcript and chat.settings specs included in L11                                                                                |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | npm run typecheck ok; oxlint --type-aware on the changed files clean                                                                                                                                                |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no running stack was called                                                                                                                                                                                         |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | not deployed                                                                                                                                                                                                        |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec was run                                                                                                                                                                                                 |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no role or plan tier changed                                                                                                                                                                                        |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen changed                                                                                                                                                                                                   |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | not walked on a deployed build                                                                                                                                                                                      |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | unit tests: a long value keeps head and tail, the newest result stays whole, older ones are clipped and keep their hash, a larger window keeps more                                                                 |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | npm run tunables:check OK; 3 new registry settings chat.agentToolResultMaxChars (16384), chat.agentToolResultsWindowPercent (40), chat.agentToolResultsMaxTokens (40000); cost bound written in ADR-325 amendment 2 |
| L11  | Regression (neighbouring features still work)                           | PASS           | vitest src/modules/chat-messages src/modules/tunable-settings: 592 files passed, 1 skipped; 9786 tests passed, 12 skipped                                                                                           |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | npm run security:check: 7 PASS, 0 FAIL, 0 SKIPPED. Tool output is untrusted text: it is only clipped, no new entry point, and the read budget is bounded by the two settings                                        |
| L13  | Performance and accessibility                                           | NOT_RUN        | no load measurement                                                                                                                                                                                                 |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | 3 setting titles and descriptions in 13 locales; vitest registry-setting in claw-frontend: 7 files, 1406 tests passed                                                                                               |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | chat service guide and ADR-325 updated; GitHub checks not read yet                                                                                                                                                  |

## Findings

- A stored tool result over 16384 characters had every long string cut to 120 characters one step after the tool
  ran.

## Open gaps

- Not verified live.
- Clipping older results changes the cached prompt prefix for that step.
