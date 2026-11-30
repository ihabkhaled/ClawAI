# QA evidence - highlight-real-video

Batch: highlight-real-video
Date: 2026-11-30
Commits: not committed (left in the working tree for the lead)
Verdict: PARTIAL

Highlight Studio's first whole jobs on real videos, local Docker stack (`https://claw.local`), real providers.
`claw-live-service` was rebuilt and recreated (`--no-deps`): the running container predated Highlight (no
`LIVE_ROLE`, no highlight volumes, DejaVu fonts only). `claw-frontend` was restarted. No other container was touched,
apart from restarts of `claw-live-service` for the restart tests.

## Videos used

| Source                                                                                                      | Licence as published                                                                                                                                                               | Used for                          |
| ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| https://archive.org/details/nasa_tv-ScienceCasts_-_Strange_Flames_on_the_International_Space_Station (4:18) | NASA ScienceCast uploaded by NASA TV; the item has no `licenseurl`. US government work under NASA's media guidelines (no implied endorsement; the NASA insignia has its own rules) | runs 1, 3, 4 and the failure test |
| https://www.youtube.com/watch?v=KRTJyDkb0EU (4:32, NASA Science)                                            | yt-dlp `license` field: "Creative Commons Attribution license (reuse allowed)". Some frames credit ESA and a named photographer                                                    | runs 2 and 5                      |

There is no file upload in the product (`/highlights/new` and `POST /highlights/sources/probe` take a link only), so
the "direct upload" run was done as a non-YouTube link.

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ---- | ----------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | `vitest run` in claw-live-service: 181 files, 2704 passed, 127 skipped. Frontend highlight files: 43 files, 415 passed. New specs failed before each fix: caption window 4 of 6, prompt speech 2 of 4, context labels 1 of 5, judge why 4 of 5, job panel 3 of 4                                                                                                                                                                                                                                                                                                                                                                         |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN | Partly done: live `npm run typecheck` exit 0, frontend typecheck with `--incremental false` exit 0, `eslint --max-warnings=0` on every changed file exit 0, the live dev container rebuilt the changed source and reports ready. `next build` was not run                                                                                                                                                                                                                                                                                                                                                                                |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS    | `curl -k` POST `/api/v1/live/sources/resolve` and GET `/api/v1/highlights/config` with `x-request-id` qa-hl-curl-1 and -2: HTTP 200, and the live log shows `request completed` with those ids and statusCode 200. TLS was verified by the Node runs (`NODE_EXTRA_CA_CERTS`). Engine log lines seen: `pick call refused ... status=429 code=QUOTA_DAILY_EXCEEDED`, `sweep source files: 18`                                                                                                                                                                                                                                              |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS    | Headless Chromium on claw.local: four-step wizard to Start (HTTP 201), job page, resume (200), clip playback (`currentTime` 4.96 s of 21.47 s), download (3,618,590 bytes), Copy tags (clipboard matched), delete clip (204, old media token then 404), delete job (202). No console error and no failed API call on those passes. Screenshots `job-{1440,768,390,ar-1440,ar-390}-*.png` in the session scratchpad `highlight-shots/`                                                                                                                                                                                                    |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS    | `scripts/qa/live-highlight-studio.mjs --probe-only`: first pass 6 probed, 12 refused by the 6-a-minute throttle (a runner bug: it did not wait on a bare 429); fixed, then the 12 rerun: 12 PROBED. All 18 corpus links probe and price. No corpus job was run                                                                                                                                                                                                                                                                                                                                                                           |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS    | Admin: policy read and publish, plan assign, wallet adjust. Pro: jobs run. Free: monthly limit 429 `HIGHLIGHT_MONTHLY_JOB_LIMIT`, 4 clips refused 400, a 77 min video refused 422 `HIGHLIGHT_SOURCE_TOO_LONG`. Pro: 4th job of the day 429 `HIGHLIGHT_DAILY_JOB_LIMIT`. Feature off: config answers `HIGHLIGHT_FEATURE_DISABLED`. An admin-owned job was not run                                                                                                                                                                                                                                                                         |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | PASS    | Job page at 1440x900, 768x1024, 390x844 and Arabic at 1440 and 390: `scrollWidth == clientWidth` each time, `dir=rtl` for Arabic. The Arabic UI follows the user's language preference, not the `/ar` path. Phone landscape was not run                                                                                                                                                                                                                                                                                                                                                                                                  |
| L08  | UAT (acceptance criteria walked as the user would)                      | FAIL    | A user cannot upload a file. A Free user cannot finish a job. Link jobs on a paid plan work end to end                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| L09  | Product verification (it does what the owner asked, edge cases decided) | FAIL    | Met: clips, title, description and one tags string in English and Arabic, download, no YouTube sync for a YouTube link. Not met: "all plans, Free with a small limit" (see finding 7); clip cuts fall inside sentences (finding 9)                                                                                                                                                                                                                                                                                                                                                                                                       |
| L10  | Business verification (money, limits, copy and claims match the code)   | FAIL    | Charges matched the estimate rules (analysis 5 min x 12,000, renders x 30,000, picks at or under their reserve; each job inside its estimate), once each across a restart and a SIGKILL; cancel charged analysis 60,000 plus the 6 judge calls made; 0 open holds. A job failed by us left the month at 0 used, a cancelled and deleted one counted 1. FAIL because the job figure is above the wallet debit (finding 5)                                                                                                                                                                                                                 |
| L11  | Regression (neighbouring features still work)                           | PASS    | Whole live-service suite green; after the rebuild `/live/sources/resolve` 200 (RECORDED, YOUTUBE) and GET `/live/history` 200; health `highlights: ready`. No live captioning session was started                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| L12  | Security (authz and IDOR, secrets, injection)                           | FAIL    | Two-user and hostile-link matrix 36/36 and 9/9 (every job, clip, stream and token route; loopback, private, CGNAT, ULA, metadata, docker names, userinfo tricks, `file:`, `ftp:`). Media tokens found in the nginx log (72 media lines, path written as `/media/-`) and the live log (`[REDACTED]`): 0. Publish ownership could not be proven live (uploads off refuses first). `npm run security:check`: 6 PASS, 1 FAIL: 3 code-scanning alerts already open on main (101 request-forgery `pinned-request.utility.ts`, 102 `highlight-worker-db.utility.ts`, 103 the network proof script), not caused by this change and not dismissed |
| L13  | Performance and accessibility                                           | NOT_RUN | Timings only: run 1 (4:18 source, 3 clips in both shapes) took about 2 min 30 s from create to completed; the longest stream gap was 15 s (during a restart), else under 9.5 s. The hostile time budget specs pass (one caught a slow first version of the copy fix). No accessibility audit and no long-video run                                                                                                                                                                                                                                                                                                                       |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | 3 strings changed in all 13 highlight locales, typecheck with `--incremental false` exit 0. Arabic output job: titles, descriptions, tags and burned right-to-left captions read correctly on the frames (one awkward phrase in one title). Translations were not checked by native speakers                                                                                                                                                                                                                                                                                                                                             |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN | Docs updated (live CLAUDE.md, service guide, ADR-237, frontend page). `knowledge:check` fails with 12 stale generated files; the tree also holds other sessions' uncommitted work, so `knowledge:build` is left to whoever commits. Nothing was pushed, so no CI run exists                                                                                                                                                                                                                                                                                                                                                              |

## Findings

Fixed (test first):

1. **Captions were wrong (launch blocker).** A transcript line is a chunk of up to 29 s; the whole text was squeezed
   into its overlap with the clip. Heard with a second speech model: clip 1 began "Space station flame balls..." while
   the burned text showed two sentences from before the clip. `highlightSpeechWithin` now keeps and times only the
   words inside the cut. Against the YouTube video's official captions, 38 line starts: median 0.79 s off, 90th
   percentile 1.71 s, worst 1.96 s. Frames of later jobs match the speech. It is an estimate: an edge word can be
   missing or extra.
2. Judges and copy got speech cut at 300 characters a line, plus words from outside the clip.
3. A judge's reason claimed words spoken after the clip: the context speech is now labelled as not in the clip. One
   real job after the change showed no such claim; that does not prove a model never will.
4. The clip's "why" named internal candidate ids ("duplicates c04").
5. (wording only) The screen said "Spent X" while the wallet lost less: now "up to X".
6. A paused job said "The work continues"; the `CREDITS` text blamed only credit when chat's token quota caused it.

Also fixed: the corpus runner did not wait on the probe throttle.

Open:

7. **Free cannot finish a job.** Picks are paid from the wallet (Free holds 0; `HIGHLIGHT_MODELS` is not on the free
   allowance). With 0.30 USD added, chat's Free daily token quota refused COPY (`QUOTA_DAILY_EXCEEDED`). The run
   finished only after this test user's quota counters were deleted. The platform pays the analysis of every such
   paused job, and a pause never resumed counts against the month.
8. **Shown spend above the debit** for accounts that are not pay-as-you-go (auth discloses no settled cost, ADR-078
   F108). Debited / shown, USD: run 1 0.257 / 0.309; run 2 0.0147 / 0.064; run 3 0.165 / 0.214; run 4 0.074 / 0.112.
9. **Clip quality.** Most cuts were `HARD` and inside a sentence; every clip of both YouTube jobs was exactly 20.0 s
   (the minimum); two of those three ranges are the opening 40 s back to back, and the outro "For more..." was picked.
10. Smaller: "Best first" can show a lower score above a higher one (rank follows variety, not score); "Judged by"
    shows `models/...` keys; the picker lists every cloud model; the default approved maximum is 50 USD for a job
    estimated at 0.37; in the dev container `docker restart` does not reach node.

## Money

Real provider spend about 0.13 USD: platform calls 0.0508 (speech, research, vision) plus 0.0832 debited for the
picked models. The 20 research searches used Ollama Web Search (subscription, no per-call price). The 0.69 USD of
`HIGHLIGHT_STUDIO` debits is our own price on test wallets.

## Cleanup

All highlight jobs of the test users deleted through the API (0 rows, work and clip volumes empty, 0 open
reservations). The five `qa-highlight-` users are `SUSPENDED` with no live session (the admin delete deactivates).
Policy restored: version 6 equals the seeded config, `featureEnabled: false`. During testing the policy was changed
twice more (feature on; a 1 MiB disk budget to force a failure), and one job's `source_expires_at` was moved back to
force the sweep. Temp files in the containers removed.

## Open gaps

- L02: `next build` (the lead, with the commit).
- L08, L09: file upload decision and the Free plan decision (owner).
- L10: settled cost disclosure for `HIGHLIGHT_MODELS` (owner and lead).
- L12: triage the 3 code-scanning alerts (lead).
- L13: accessibility audit and a real job over 30 minutes (QA). Nothing longer than 4:32 has run.
- L15: `knowledge:build`, commit and CI (lead).
- Not run at all: Google/YouTube upload, the production two-container worker with a real job, concurrent jobs,
  a job with the user's picks from a provider other than Gemini.
