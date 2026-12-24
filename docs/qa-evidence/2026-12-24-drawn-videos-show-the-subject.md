# QA evidence - drawn-videos-show-the-subject

Batch: drawn-videos-show-the-subject
Date: 2026-12-24
Commits: this commit
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                   |
| ---- | ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Linux check: convert-worker 233 tests, chat-service video-director 35 tests, all passed. New tests failed on the old code first, except one Chinese case added later |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | types, lint and format PASS in convert-worker and chat-service (same Linux check)                                                                                    |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | Needs the deployed version; one free drawn video in the production round                                                                                             |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen changed; the result is a video file                                                                                                                        |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | motion.engine.spec renders with the real ffmpeg in the Linux container                                                                                               |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No role or plan changed                                                                                                                                              |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | PASS           | Six styles in 16:9, 9:16 and 1:1, English and Arabic: the automatic check found no overlap and nothing outside the frame; sheets in .clawai-lab/motion-samples/wave2 |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Same production round as L03                                                                                                                                         |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | art.spec: 27 drawings chosen from the heading in 13 languages; war, illness, prayer and election headings return no drawing. Four sheets viewed by the reviewer      |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | No price changed; a drawn video still calls no picture vendor                                                                                                        |
| L11  | Regression (neighbouring features still work)                           | PASS           | The older motion specs ran with L01                                                                                                                                  |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check` at 22:02: 7 PASS, 0 FAIL, 0 SKIPPED. A title with url( or @import no longer breaks the video and reaches no filter or path                  |
| L13  | Performance and accessibility                                           | PASS           | Two 7 s renders took under 5 s each with 411 and 470 MB; a 60 s render of the new look was not measured                                                              |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | The word lists cover 13 languages; Arabic sheets were viewed. Native speakers did not read them                                                                      |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | convert-worker service guide, the scene skill and the two module guides; GitHub checks are read by the landing                                                       |

## Findings

- In square frames the picture pushed long lists until rows printed over each other. Fixed.
- Titles on war, illness, prayer and elections got cheerful pictures. Fixed.
- Wrong pictures for some words (sales drop showed water). Fixed.

## Open gaps

- Time and memory of a 60 s drawn video with the new look.
- L03 and L08 follow on production after the release.
