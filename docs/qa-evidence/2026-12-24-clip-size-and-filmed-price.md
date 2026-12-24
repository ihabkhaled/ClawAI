# QA evidence - clip-size-and-filmed-price

Batch: clip-size-and-filmed-price
Date: 2026-12-24
Commits: this commit
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                  |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Linux copy of 2df124782 plus this change: chat 343 of 343, image 163 of 163, over the changed files and their neighbours                            |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | typecheck exit 0 and lint exit 0 in chat-service and image-service (Linux)                                                                          |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | The bugs were found live on v1.334.0 with the log lines below; the fix is called live after the deploy                                              |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | No screen changed; the video card is photographed in the long-video proof after the deploy                                                          |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No committed end-to-end spec calls a paid video vendor                                                                                              |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | No role or plan check changed; live, a Pro account with no credit was refused in words before anything was made                                     |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout changed                                                                                                                                   |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | The same two requests (a 480p clip, a filmed video of two scenes in Arabic) are sent again after the deploy                                         |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Owner, 2026-12-24: the asked size is what is made; one video may cost up to $8; long videos go on only after their live test                        |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | A filmed scene is quoted from its own price row; a model with no row is still refused, never free (spec)                                            |
| L11  | Regression (neighbouring features still work)                           | PASS           | vitest 343 of 343 (chat) and 163 of 163 (image), a request without a size included; live drawn video of 15 s made in 68 s                           |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | No new input reaches a query or a command; the size is a checked whole number; image-service still refuses sizes no model makes                     |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | One map lookup and one number; no new call                                                                                                          |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | The size is read from Arabic digits and text too (spec); no text shown to a user was added                                                          |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | Chat guide, image and chat CLAUDE.md, flagship, model catalog, settings reference, media pricing, media spec; GitHub checks are read by the landing |

## Findings

(bugs found while testing, what was fixed, what is still open and why)

## Open gaps

(every NOT_RUN or FAIL lane again, with who closes it and when)

## Findings (live, v1.334.0, 2026-12-24)

- "480p" was read and dropped: the row had no height and the clip was filmed at 1280x720.
- The shown thinking said "I cannot directly generate or render video files" while the clip was being filmed.
- A filmed video of two scenes was refused: `quote: no usable price for VIDEO_GROK/grok-imagine-video-1.5-lite@720p`. Prices are kept
  under `GROK`. `media.video.projectsEnabled` was on from 18:21 to 18:25 UTC for the test and is off again.
- Read aloud used Google first, from an old admin list. The list was emptied through the admin API; Grok then answered in 0.8 s.
- Cost of all live tests, from our own price rows and not from a vendor bill: about $0.62.
