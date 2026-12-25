# QA evidence - media-kept-on-lane-timeout-and-refused-tools

Batch: media-kept-on-lane-timeout-and-refused-tools (chat-service)
Date: 2026-12-25
Commits: this commit
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                  |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | 1251 passed, 3 skipped (media, candidate chain, chat execution, compare, long input, video, credit) |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | chat-service `tsc --noEmit` clean; `oxlint --type-aware` on the changed files: 0 warnings, 0 errors |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | Needs the deployed build and a model that refuses tools, or a lane past its deadline                |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | Same reason as L03; the compare card already renders media for any lane status (read, not walked)   |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No e2e spec drives either case                                                                      |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN        | The plan gate runs before the loop; not walked signed in                                            |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No screen changed                                                                                   |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Needs the deployed build                                                                            |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Specs: refused tools (picture, video, credit, re-run, ordinary question, compare) and lane timeout  |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_RUN        | No live ledger; specs show one start per turn and no cancel after the media exists                  |
| L11  | Regression (neighbouring features still work)                           | PASS           | The same run; one older loop spec changed on purpose (refused tools now makes the asked picture)    |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN        | No new route or input; `security:check` is run by the landing                                       |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | No screen; no extra model call                                                                      |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No new user text; the stopped lane reuses the existing English stopped text                         |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | service-guide-chat updated; GitHub checks are read by the landing                                   |

## Findings

- The stopped-lane text is the existing "Generation stopped at your request.", which says "your request" although a
  deadline stopped the lane, and it is English only.
- Specs red first: 5 of 8 new cases failed before the code.

## Open gaps

- A picture still being generated when the lane's deadline passes is cancelled, as before.
- The refused first request may already have streamed text that the stored answer replaces or follows.
