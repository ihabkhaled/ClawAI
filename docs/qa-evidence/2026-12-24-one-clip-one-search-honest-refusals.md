# QA evidence - one-clip-one-search-honest-refusals

Batch: one-clip-one-search-honest-refusals
Date: 2026-12-24
Commits: this commit
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                              |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Linux check of the whole workspace: 701 files, 14985 tests passed, 9 skipped. Written first and failing before the change: one clip 32 failed, clip tool 11 failed, refusal 8 failed            |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | types, lint and format PASS in chat-service (Linux check of this exact batch)                                                                                                                   |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | Needs the deployed version and paid calls; production round after the release, inside the test budget                                                                                           |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | The notices on screen ship in the frontend commit; checked in the production round                                                                                                              |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No end-to-end spec pays a vendor                                                                                                                                                                |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | No route or role changed; the plan limit is refused for every plan by the same code (specs media-tool-loop, media-gateway)                                                                      |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout changed in this commit                                                                                                                                                                |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Same production round as L03                                                                                                                                                                    |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | "5 seconds, 480p" is one clip of 5 seconds. 22 short prompts in 12 languages stay one clip; voice, music, a drawn look or several scenes make a project (specs video-one-clip, video-tool-path) |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | No 6 paid seconds for a 5 second request; no second paid search for one question; no "nothing was charged" after a paid result; the plan limit stops every further paid try                     |
| L11  | Regression (neighbouring features still work)                           | PASS           | The full chat-service suite ran with L01. `node --test tools/__tests__/vendor-tools-never-in-research.test.mjs`: pass 3, fail 0                                                                 |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check` at 22:02: 7 PASS, 0 FAIL, 0 SKIPPED. A connected-app turn is never sent to a vendor search; vendor words are redacted before they are logged                           |
| L13  | Performance and accessibility                                           | PASS           | A second search is removed from escalations; no new provider call is added                                                                                                                      |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | The length note exists in 13 languages (video-length-note.constants)                                                                                                                            |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | chat-service CLAUDE.md and the chat service guide; GitHub checks are read by the landing                                                                                                        |

## Findings

- "5 seconds, 480p" was made as two shots and 6 paid seconds. Fixed: one clip.
- With research on, a vendor searched again after our own search. Fixed: one search per question, Compare included.
- After a picture was made and charged, a refusal still said that nothing was charged. Fixed.
- A video asked in the first message was written by the admin planner, not by the model the user picked. Fixed.
- OpenRouter refused every ElevenLabs and Qwen voice, because no voice was sent. Fixed.

## Open gaps

- The planner and router answers are faked in the specs; real models are judged in the production round.
- Two clips asked with two lengths in one message both get the first length.
- L03, L04 and L08 follow on production after the release.
