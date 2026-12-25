# QA evidence - media-card-kept-after-empty-round

Batch: media-card-kept-after-empty-round (chat-service media tool loop)
Date: 2026-12-25
Commits: this commit
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

Production evidence for the bug (v1.340.0, project cmy2uf2tj000001p4piccnllx, message cmy2ueuf0000201o6onha8b51, UTC):
10:23:54 image-service created the video project; 10:23:58 the next model round returned 0 output tokens
("Provider returned an empty response"); the turn was answered again by gpt-4o-mini, which said the video
could not be made. The video finished at about 10:24:50 and the thread had no card.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                      |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | 6 new cases failed before the change, 362 of 362 after it (17 spec files of the loop, chain and review) |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | chat-service `tsc --noEmit` clean; `oxlint --type-aware` on the changed files: 0 warnings, 0 errors     |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | Needs the deployed build and a model that returns an empty round; cannot be forced on production        |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | Same reason as L03                                                                                      |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No e2e spec drives the media tool loop                                                                  |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No permission or plan check changed                                                                     |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No screen changed                                                                                       |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Needs the deployed build                                                                                |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Empty round, failing round, picture and video cases, and "nothing made still fails over" are specs      |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_RUN        | No live ledger; the change stops a second model turn and a lost card, it adds no charge                 |
| L11  | Regression (neighbouring features still work)                           | PASS           | The same specs include Stop, content refusal, budget and fail-over cases                                |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN        | No new input or route; `security:check` is run by the landing                                           |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | No new call and no screen                                                                               |
| L14  | i18n (13 locales, RTL)                                                  | NOT_RUN        | The video sentence is the existing translated one; the picture and audio fallback sentence is English   |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | service-guide-chat updated; GitHub checks are read by the landing                                       |

## Findings

- The same turn also made a separate speech file next to the video's own voice (the model called both tools). Not changed here.

## Open gaps

- A Compare lane that runs past its own time limit is answered as timed out, so its card is not shown (older than this change).

- L03, L04 and L08 after the release.
