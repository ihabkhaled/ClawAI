# QA evidence - cut-off-answer

Batch: cut-off-answer
Date: 2026-12-29
Commits: (fill in after committing)
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                       |
| ---- | ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest runtime-v2 specs: 41 files, 598 tests passed (new spec: 6 tests)                                  |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | claw-chat-service tsc --noEmit exit 0, npm run typecheck ok, oxlint on changed files clean, build exit 0 |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | no running stack was called                                                                              |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | not deployed                                                                                             |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | no e2e spec was run                                                                                      |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no role or plan tier changed                                                                             |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen changed                                                                                        |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | not walked on a deployed build                                                                           |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | unit tests: continued, not continued on stop, round limit, failed round, empty round, one stored answer  |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_RUN        | a cut answer can now cost up to 20 more paid calls; one usage report per call is unit tested only        |
| L11  | Regression (neighbouring features still work)                           | PASS           | vitest src/modules/chat-messages: 578 files passed, 1 skipped; 9471 tests passed, 12 skipped             |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN        | security check not run                                                                                   |
| L13  | Performance and accessibility                                           | NOT_RUN        | no load measurement                                                                                      |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user text changed                                                                                     |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | chat service guide updated; not committed or pushed, so no GitHub checks                                 |

## Findings

- A closing answer stopped by the output limit was saved as finished by the coding-agent loop.
- While finishing the fix: an empty later round with a normal finish reason would have cleared the cut flag, and the
  stored input token count was the sum of all rounds instead of the last call's.

## Open gaps

- Not deployed and not verified live.
- A credit or quota refusal in a later round keeps the written part and ends the run as completed, not paused.
- A tool request a model writes as text in a later round is joined into the answer, not run.
- The run journal clamps one turn's text to 64 KiB; the stored message keeps the whole answer.
