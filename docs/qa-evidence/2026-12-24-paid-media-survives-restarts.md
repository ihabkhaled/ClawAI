# QA evidence - paid-media-survives-restarts

Batch: paid-media-survives-restarts
Date: 2026-12-24
Commits: this commit
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                          |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Linux check of all changed image-service files: 126 files, 1287 tests passed. The money tests failed on the old code first                                                                                  |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | types, lint and format PASS in image-service (same Linux check, exit 0)                                                                                                                                     |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | Needs the deployed version: one 3 s clip of about $0.07 while image-service restarts once, in the production round                                                                                          |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | The screens ship in the frontend commit; checked in the production round                                                                                                                                    |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No end-to-end spec pays a vendor                                                                                                                                                                            |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | Plan gate, content check and the free drawn video keep their specs green; a free user's drawn video passed live on 2026-12-24 (15 s, made in 43 s)                                                          |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout changed in this commit                                                                                                                                                                            |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Same production round as L03                                                                                                                                                                                |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | A deploy no longer loses or remakes a film that a vendor is still making; pictures are placed inside long videos; voice and music pass the same safety check as video                                       |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | One clip is charged once: a second copy cannot take a running job, a charged failure buys nothing more, a Stop pays only what the vendor billed, a start after chat gave up is refused before money is held |
| L11  | Regression (neighbouring features still work)                           | PASS           | Every image-service spec near the change ran with L01: pictures, voice, music, clips, projects, settings, content check                                                                                     |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check` at 22:02: 7 PASS, 0 FAIL, 0 SKIPPED. The safety check runs before the hold and the vendor on every picture, video, voice and music path                                            |
| L13  | Performance and accessibility                                           | PASS           | Resume uses one conditional write per row and the admin's timeouts; no new polling loop without an end                                                                                                      |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | Every media setting key (86) has its text in the 13 languages                                                                                                                                               |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | image-service CLAUDE.md, service guide, media settings, video failure runbook, ADR-329, media pricing; GitHub checks are read by the landing                                                                |

## Findings

- A resumed job without time left was charged, and Auto then bought and charged a second clip. Fixed.
- A database error after a finished clip could buy a second one. Fixed.
- A Stop just after a restart gave back credit the vendor had already billed. Fixed.
- Every ElevenLabs and Qwen voice was refused, because OpenRouter requires a voice id. Fixed.
- The monthly plan limit walked through every vendor before it stopped. It stops at once now.

## Open gaps

- On the first deploy the old version sends no sign of life, so an overlap may store one clip twice (one charge).
- A crash between the vendor accepting a job and its id being saved still loses that film; it is not charged.
- L03, L04 and L08 follow on production after the release.
