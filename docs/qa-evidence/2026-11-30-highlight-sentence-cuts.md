# QA evidence - highlight-sentence-cuts

Batch: highlight-sentence-cuts
Date: 2026-11-30
Commits: not committed (left in the working tree for the lead)
Verdict: PARTIAL

Highlight Studio clips started and ended mid-sentence. Local Docker stack (`https://claw.local`), real providers. Only
`claw-live-service` ran new code (the dev container rebuilds from `src/`); `claw-frontend` and `claw-speech` were
restarted.

## Root cause (from code and from the real transcripts)

1. No sentence existed anywhere: a transcript row is a chunk of up to 29 s with no word timing, and the only speech
   edges the cutter trusted were gaps between chunks. Real lightning job: 0-29000, 27500-56500, ... (no gap).
2. SCAN heard no pause: narration over music never falls to `silencedetect`'s -35 dB, and where a gap is digital
   silence, the per-second half-covered rule lost most of them. All 28 real sentence gaps of the lightning video are
   visible in 20 ms energy frames (against independent word timestamps).
3. Scene changes were only used where no chunk line ran, which was almost nowhere.
4. So the cut kept the raw time (`HARD`) and `lengthen` set `end = start + minimum`: every old YouTube clip was 20.0 s.
5. The outro was an ordinary observed moment: nothing in the prompts or the code excluded it.

## Videos

| Source                                                                                               | Licence as published                                   | Length |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ------ |
| https://archive.org/details/nasa_tv-ScienceCasts_-_Strange_Flames_on_the_International_Space_Station | No `licenseurl`; US government work (NASA ScienceCast) | 4:18   |
| https://www.youtube.com/watch?v=KRTJyDkb0EU                                                          | yt-dlp: Creative Commons Attribution (reuse allowed)   | 4:32   |
| https://www.youtube.com/watch?v=4UD21rCcPpU (NASA Science Live Ep. 2: Going Interstellar)            | yt-dlp: Creative Commons Attribution (reuse allowed)   | 31:46  |

## How a clip edge was judged

- **Clip-audio check (main).** The exact audio of each clip is transcribed on its own by local faster-whisper; its
  first and last words are found in the ground truth (lightning and the long show: official captions; flames: a
  separate whole-video transcript) and must open and close a sentence there. No timestamp is used.
- **Word-time check.** The word that has ended by the cut (+0.15 s) ends a sentence. Whisper pulls a word's start
  early into the silence before it, so each doubtful one was settled on the audio level.
- **Caption times** (lightning only): within 1.0 s of a caption sentence start or end.
- Chance: a random second during speech passes the word-time check 18% to 27% of the time.

## Results

Short videos, 3 clips a job, 20 to 45 s. Before = the 12 clips of the four earlier jobs (old code). After = one job per
video on the final cutter (6 clips).

| Check                     | Before: starts, ends, both | After: starts, ends, both                                               |
| ------------------------- | -------------------------- | ----------------------------------------------------------------------- |
| Clip audio                | 7/12, 9/12, 5/12           | 6/6, 4/6, 4/6                                                           |
| Word times                | 7/12, 7/12, 3/12           | 5/6, 5/6 (one start miss is silent audio until 109.52 s, cut at 109.43) |
| Caption times (lightning) | 4/6, 0/6                   | 3/3, 2/3                                                                |
| Clip lengths              | six clips exactly 20.0 s   | 20.8 to 39.2 s                                                          |

The two failed ends: "surface of the sphere. | Not hither and yon" and "...or TLEs. | Flashes and glows". Both are a
real pause (0.6 s and 1.1 s) where the service's speech-to-text wrote a full stop; the other transcript or the captions
write a comma or a semicolon. No word is clipped. The clip-audio before-count is generous: the captions write "red. Or
blue. Or even green.", so a cut after "or blue" counts as clean. An intermediate-build run of both videos scored 6/6
starts and 5/6 ends.

Long video, 10 clips, 20 to 60 s, final cutter (job `cmx313nla00007ymv68iokx50`): judged by ear and captions
**starts 7/10, ends 6/10, both 3/10** (two borderline cuts counted as failures: "So, | no pressure here" and
"astrophysicist | And I would"). Clip-audio against the live broadcast captions: 3/10, 6/10, 0/10 (those captions
drop and rewrite words, and five matches scored under 0.75). Word times: 6/10, 3/10. The first long run (job
`cmx304dcx00cfwymvs85irvdh`, one build earlier) judged by ear 8/10, 7/10, 5/10; the judges picked other clips, so the
two are not a comparison. **Unscripted talk is not good enough.** Failures: people pause mid-sentence
("approximately 11 | billion", "we will be returning | to that"), and a full stop's second is only estimated inside a
29 s chunk.

The "approximately 11 | billion" cut had its own cause: speech-to-text wrote a fake running clock ("00:04 seconds.")
into 2 of 79 chunks, which was also burned into that clip's captions. The stamps are now removed. That fix came after
the last long job; it was replayed offline on the job's transcript (that boundary is gone) and not run as a new job.

Offline experiment, not product code: the long audio in 217 pieces of 5 to 12 s cut at pauses (0.013 USD). Of 7
mid-sentence places confirmed by hand, the current build on 29 s chunks still offers 4 as clean (3 after the stamp
fix) and the short pieces offer 1. The whole-transcript score did not move (59% against 55% on word times, a noisy
truth for free speech), so this is evidence, not proof. It needs about 3 times the platform's speech calls.

| Lane | What                                                                    | Status  | Evidence or reason                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ---- | ----------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS    | claw-live-service `vitest run`: 185 files, 2765 passed, 127 skipped. Frontend highlight specs: 41 files, 388 passed. `highlight-worker-db-role.pg.spec.ts` on a throwaway Postgres database (dropped after): 62 of 62, with `pauses` written as a list and as NULL under the restricted role. New specs failed before each fix (pauses, sentences, cuts, live-show chunks, titles, clock stamps, model names)                                                                                   |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN | Partly: live `npm run typecheck` 0 errors, frontend `tsc --noEmit --incremental false` exit 0, `eslint --max-warnings=0` on the changed files exit 0, and the live dev container compiled and started the final source. `next build` was not run                                                                                                                                                                                                                                                |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS    | TLS-verified Node requests with `x-request-id` qa-cuts-curl-1 to 3: `/highlights/config` 200, job clips 200 (3 clips), `/live/sources/resolve` 200, and the live log shows `request completed` with statusCode 200. Engine log: `shortlist jobId=cmx313nla00007ymv68iokx50 candidates=30 windows=4`; all 30 candidates stored `SOFT`                                                                                                                                                            |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS    | Headless Chromium: long job at 1440 and a 3-clip job at 390: scores listed in descending order under "Best first", no `models/` text, "Judged by: gemini-3.5-flash-lite, ...". Screenshots `long-1440.png`, `light2-390.png`, `light2-ar-390.png`, `light2-ar-1440.png` in the session scratchpad `sent/run/debug-shots/`. One hydration error on the first load of a freshly restarted dev server; two reloads of that page logged 0 errors. Jobs were created through the API, not the wizard |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN | `scripts/qa/live-highlight-studio.mjs` was not rerun; jobs were driven by session scripts. The committed stage-chain spec runs in L01 over fake edges                                                                                                                                                                                                                                                                                                                                           |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN | Partly: all jobs on Pro; no permission or plan code changed. Free and admin-owned jobs were not run                                                                                                                                                                                                                                                                                                                                                                                             |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_RUN | Partly: 390 and 1440 in English and Arabic (`dir=rtl`, scrollWidth equals clientWidth). 768 and landscape were not run; no layout changed                                                                                                                                                                                                                                                                                                                                                       |
| L08  | UAT (acceptance criteria walked as the user would)                      | FAIL    | "Clips do not start or end mid-sentence" holds on narration at the starts, misses 2 of 6 ends at clause level, and fails on unscripted talk (long video above)                                                                                                                                                                                                                                                                                                                                  |
| L09  | Product verification (it does what the owner asked, edge cases decided) | FAIL    | Done: sentence cuts inside the user's length, mid-speech cuts give way to clean ones, outro and call-to-action sentences excluded (all three real outros detected: "For more information ... stay tuned to", "For more electrifying information ... visit", "We'll see you next time"), judge and observe prompts refuse them, ranks follow the score, `models/` hidden. Not met for unscripted talk                                                                                            |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS    | No new model call: judge and copy plan, shortlist and speech chunk plan unchanged; pauses are computed from audio already extracted. Job charges 0.191 to 0.219 USD against 0.279 approved, long 0.867 and 0.870 against 0.931; `highlight_spend_reservations` open rows 0                                                                                                                                                                                                                      |
| L11  | Regression (neighbouring features still work)                           | PASS    | Whole live-service suite green; `/live/sources/resolve` 200 (`RECORDED`, `YOUTUBE`) and GET `/live/history` 200 on the rebuilt container. Seven real highlight jobs completed with all clips rendered                                                                                                                                                                                                                                                                                           |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS    | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED. Another user: job, clips, media token and clip edit each 404; anonymous 401. New readers of untrusted text (sentence splitter, outro patterns, clock stamps, WAV parser) each have a time-budget spec; the WAV parser returns null for anything but 16-bit PCM. No new route, env var or secret; the migration only adds a nullable column                                                                                                 |
| L13  | Performance and accessibility                                           | NOT_RUN | Partly: the 31:46 source finished in 292 s and 285 s (first and final run), 4:18 to 4:32 sources in 60 to 99 s of engine time; pause detection on a 2 MiB chunk stays under the 2 s spec budget. No accessibility audit                                                                                                                                                                                                                                                                         |
| L14  | i18n (13 locales, RTL)                                                  | PASS    | No dictionary string changed; Arabic job page at 390 and 1440 is right-to-left without overflow. Outro patterns cover the 13 locales' languages in specs for English, Arabic and Spanish; only English was seen on real video                                                                                                                                                                                                                                                                   |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN | Updated: live CLAUDE.md, service guide, ADR-237, frontend CLAUDE.md and page note. `knowledge:check` reports stale generated files; the tree also holds uncommitted marketing work, so `knowledge:build` is left to whoever commits. Nothing was pushed, so no CI run exists                                                                                                                                                                                                                    |

## Findings

1. Root cause and fix as above. TRANSCRIBE now measures pauses in each chunk's WAV; a sentence edge is trusted only
   where punctuation and a pause agree; the cutter picks both edges together inside the user's length.
2. Fixed during real runs, test first: a sentence end matched to a comma in a slow list; overlapping chunk joins
   treated as stops; a full stop moved onto a hesitation; gaps under 300 ms; "Dr." ending a sentence; the long show's
   sign-off sitting before the last 10% (a trailer after it became a clip); fake clock stamps from speech-to-text.
3. The 29.0 s "precisely." join: the speaker really stops for 0.9 s and both speech models write a full stop; the
   official captions write a comma. Audio and punctuation cannot see this kind.
4. Not fixed, outside this change: chat-service `internal/chat/generate` answered 500 (`Cannot read properties of
undefined (reading 'content')`) for `gemini-2.5-flash-lite` on two judge batches of each long job. The job
   finished on the other two judges, and the retries added waiting.
5. Smaller: on the long show several clips are neighbours of one interview; a sentence end followed by a long music
   gap can leave seconds without speech at a clip's end (6 s seen on one intermediate run).

## Money

Real provider spend 0.34 USD: platform calls 0.145, judge and copy picks debited 0.184, the short-piece experiment
0.013. Local whisper is free. `HIGHLIGHT_STUDIO` debits are our own price on test wallets.

## Cleanup

All seven jobs deleted through the API (0 rows left for the QA users, 0 open reservations, 0 publications). The three
new `qa-highlight-` users are deactivated with no live session. Policy restored: version 8 equals the starting config,
`featureEnabled: false`. Temp files in the containers and the throwaway database removed.

## Deploy

`live-service` only (image shared with `highlight-worker`, so recreate both). The migration
`20261130100000_highlight_transcript_pauses` adds a nullable column and runs when live-service starts; the worker's
table grant already covers it. No file-service, shared-types or env change. A job transcribed before the deploy has no
pauses and cuts as before.

## Open gaps

- L02: `next build` (the lead, with the commit).
- L05: corpus runner (QA). L06: Free and admin runs (QA). L07: 768 and landscape (QA). L13: accessibility audit (QA).
- L08, L09: unscripted talk. Decide on speech-to-text pieces of at most 12 s (owner and lead), or launch for narrated
  video only.
- L15: `knowledge:build`, commit and CI (lead).
- Not run: non-English video, a new job after the clock-stamp fix, the production two-container worker.
