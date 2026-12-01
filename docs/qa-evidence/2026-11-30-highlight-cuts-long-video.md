# QA evidence - highlight-cuts-long-video

Batch: highlight-cuts-long-video
Date: 2026-11-30 (finished 2026-12-01)
Commits: not committed (left in the working tree for the lead)
Verdict: PARTIAL

Highlight Studio cut quality on unscripted talk, and real jobs on sources longer than 30 minutes. Local stack
(`https://claw.local`), real providers, no production write. Only `claw-live-service` ran new code. Decision:
[ADR-247](../13-adr/adr-247-highlight-speech-pieces-and-forced-cuts.md).

## Sources

| Source                                                                                                   | Rights                                                                        | Length |
| -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------ |
| https://www.youtube.com/watch?v=4UD21rCcPpU, "NASA Science Live Ep. 2: Going Interstellar", NASA Science | yt-dlp `license`: "Creative Commons Attribution license (reuse allowed)"      | 31:46  |
| https://www.youtube.com/watch?v=Q-H0dPPdg3w, an Arabic gaming live stream, given for this test           | No licence field; the lead reports the owner asked and says it is his channel | 98:34  |

Marketing frames (NASA only, no identifiable face): `highlight-shots/nasa-cc-by_clip-portrait_*.png` in the session
scratchpad. Footage credit: NASA Science, "NASA Science Live Ep. 2: Going Interstellar", CC BY. The frames show the
NASA insignia and "NASA Science Live" graphics, which have their own usage rules.

## Item A: cut quality

Root cause, measured with a check that needs no timestamps (the 8 s before and after each place transcribed on their
own): a full stop inside a 29 s chunk is placed by its share of the letters, and in free speech it lands on the wrong
pause. Far from a chunk edge 37% of "clean" places were wrong on both sides, near one 10%. Short pieces then exposed
three rules that trusted a join or a piece without a full stop. Numbers and the fix are in ADR-247.

| Measure on the 31:46 show                                            | Before      | After                                           |
| -------------------------------------------------------------------- | ----------- | ----------------------------------------------- |
| Places the cutter calls clean: right on both sides / wrong on both   | 54% / 27%   | 66% / 15% (short pieces, before the join rules) |
| Real cutter, 28 clips, graded blind: edge is a clean sentence break  | 35/56 (62%) | 40/56 (71%)                                     |
| Edge inside a sentence                                               | 14/56 (25%) | 12/56 (21%)                                     |
| Clips clean at both ends                                             | 11/28 (39%) | 16/28 (57%)                                     |
| Whisper-small also wrote a full stop there, both ends (30 s moments) | 38%         | 29%                                             |

The last row moved the wrong way: the two speech models punctuate free speech differently. The blind grade was done
by one reader (the agent), on the video the rules were found on.

Cost of speech-to-text, same day and rate card: 29 s chunks 79 calls, 0.042 USD per source hour; pieces 217 calls,
0.049 (+16%). Noisy gaming audio: +21% recorded on the same 10 minutes, about +62% counting truncated attempts that
file-service does not record. The whole 98 minute stream: about 0.053 recorded, at most 0.105 per source hour. The
user's price is unchanged.

## Item B: long jobs through the real API

| Job                        | Result                                                                                          | Charged / approved (USD)      |
| -------------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------- |
| NASA 31:46, English, 10    | COMPLETED, 10 clips, all `SOFT`; about 9 min with restarts                                      | 0.842 / 0.931                 |
| Arabic stream 98:34, run 1 | FAILED at JUDGE (`HIGHLIGHT_MODEL_QUORUM`): chat-service did not compile (another track's edit) | 1.182 (analysis only) / 1.844 |
| Arabic stream 98:34, run 2 | COMPLETED, 10 clips, `ar`, all `SOFT`                                                           | 1.806 / 1.844                 |

Run 2 stage times: download 22 min (the platform slowed it), SCAN 7 min, TRANSCRIBE 6 min (224 chunks, 632 rows),
RESEARCH to COPY under 2 min. The PC stopped during RENDER (no log from 23:38 to 10:00 UTC); on boot the job resumed
and finished. Charges after the resume: 10 analysis blocks, 26 model, 10 render, no repeated charge key, 0 open
reservations.

NASA edges (graded as in item A): 15/20 clean, 2 clause breaks, 3 inside a sentence (two are one point shared by
clips 6 and 10). Arabic edges: 19/20 fall between shouts or short sentences, 1 unclear. This was not blind, and fast
gaming talk is an easier bar than lecture sentences.

Arabic titles and descriptions: all Arabic, readable, about the gameplay (sampled frames show combat, a ship
interior, a Victory Royale). Whether each title's specific claim happens in its clip was not checked by watching.
Tags: one was half Devanagari (fixed). Captions: clip 8 burned a fake clock (fixed); clip 4 burns translated lyrics
of game music as sung lines (not changed). 115 of 632 transcript rows came back as another language; how many are
game audio and how many invented on noise was not verified.

## Source media wipe

Both completed jobs' `source_expires_at` was moved into the past in the local test database; the product's own
sweeper then removed the work folders (3.4 GB source and 375 sheets; NASA source and 121 sheets) and set
`deleted_at` on every work asset, while the 10 clips stayed. The sweeper takes 100 assets a pass, every 5 minutes
after boot, so restarts in dev delayed it. Run 1 was deleted through the API: its 3.4 GB folder and rows were gone.
Afterwards every job was deleted (0 rows, 0 job folders, 0 open reservations), and every local copy of the stream
made for testing (clips, audio, frames) was removed.

## Lanes

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Every new spec failed first. Before the reboot, on the PC: whole live-service suite 200 files, 3044 passed, 136 skipped. After the reboot Windows Application Control blocks `rolldown`'s native file, so the final code ran in a throwaway `node:26-bookworm-slim` container: 3067 passed, 133 skipped, 6 failed. 5 need `ps` or `ffmpeg`, absent from that image; 1 is another track's new `highlight-seeing-judges.spec.ts`. This track's folders: 357 passed, 62 skipped. The 3 newest tests: 3 failed with the fix removed, pass with it. `highlight-worker-db-role.pg.spec.ts` on a throwaway Postgres 16: 62 of 62 (run before the clock and tag fixes, which do not touch it) |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN        | Partly: `eslint --max-warnings=0` on this track's folders clean; prettier clean; the final `npm run typecheck` of claw-live-service reports 0 errors (mid-run it showed two errors in specs another track was editing); the dev container compiled and ran the code. No production image build                                                                                                                                                                                                                                                                                                                                                                                        |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | Probe, estimate, create, SSE stream, job, clips, media tokens, download and delete through `https://claw.local`. `x-request-id` qa-hlcut-config-1 (200) and qa-hlcut-anon-1 (401) are in the live log. Engine lines: `shortlist jobId=cmx3tprff00013ko3zxauv8g3 candidates=30 windows=4`; `pieces left as a gap seq=212 n=1` (6 chunks on run 2, each after 2 failed tries)                                                                                                                                                                                                                                                                                                           |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen, UI route or UI string changed. Rendered clip frames were inspected as images                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | `scripts/qa/live-highlight-studio.mjs` not rerun; the committed stage-chain spec runs in L01 over fake edges                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No permission, plan or route change. Jobs ran on two throwaway Pro users; ownership is in L12                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No UI change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | A source over 30 minutes, twice, gave 10 downloadable clips with title, description and tags in the chosen language; edges improved by the measures above. Unscripted talk still cuts about 1 edge in 5 inside a sentence                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Cut root cause found and measured; blocked speech piece, fake clocks (spread and glued) and mixed-script tag decided with a spec each; source wipe verified. Replaying the final code over run 2's 632 rows and tags changed exactly the 2 glued rows and dropped exactly the 1 bad tag. The whole job was not paid for again after the last two fixes                                                                                                                                                                                                                                                                                                                                |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | NASA 841,917 micro-USD = 384,000 analysis + 300,000 renders + 157,917 picks. Run 2 1,805,502 = 1,181,600 + 300,000 + 323,902, inside the approved maximum. Finding 1 below: 174,886 of run 2's model charges bought only invalid replies. Launch label unchanged                                                                                                                                                                                                                                                                                                                                                                                                                      |
| L11  | Regression (neighbouring features still work)                           | PASS           | Whole suite as in L01; a unit result in the old one-transcript shape still stores; rows numbered the old way never collide; the lightning-transcript sentence specs still pass                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Final `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED. Another user: job 404, clips 404, media token 404; anonymous 401. The gateway speech ceiling now counts pieces (one each 5 s plus one a chunk, 4 attempts): past-the-end number refused 422 through the real route in the gateway spec. New readers of untrusted text have time-budget specs (glued clocks) or sit under the existing hostile-transcript spec. No new route, env var, secret or migration                                                                                                                                                                                                                  |
| L13  | Performance and accessibility                                           | NOT_RUN        | Partly: timings above. No accessibility audit (no UI change) and no load test                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No UI string changed. Output language Arabic checked in item B                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Updated: ADR-247, ADR index, ADR-237, live CLAUDE.md, live service guide. `knowledge:build`, commit and CI are the lead's                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

## Findings

Not fixed, outside this track:

1. Run 2: `gemini-3-flash-preview` answered all 4 judge batches with an invalid reply (twice each). The job
   finished on 2 judges, and the user's job total includes 8 calls (0.175 USD) that produced nothing.
2. A unit gets 3 tries spread over about 80 s (backoff 10 s, 60 s; the 300 s entry is never reached). A chat outage
   longer than that failed run 1 after all its work, and a failed job cannot be resumed.
3. NASA job: `gemini-2.5-flash-lite` as a pick answered `CLOUD_PROVIDER_EMPTY_RESPONSE` through chat on 2 batches.
4. file-service: a `MAX_TOKENS` truncation is billed by the provider but not counted in `costMicroUsd` (about 125
   per run on the gaming stream), and a `RECITATION` block returns 502, which reads as "try again".
5. This PC: Windows Application Control now blocks `node_modules/@rolldown/binding-win32-x64-msvc`, so Vitest does
   not start on the host, and any hook that runs it will fail here. Nothing was unblocked or bypassed.

## Money

Real provider spend, this track: about 1.14 USD recorded (measurement calls 0.17; NASA 0.23; run 1 0.21; run 2
0.54, picks counted at the user debit) plus at most about 0.18 of truncated replies nobody records. About 1.32 of
the 10 USD cap. `HIGHLIGHT_STUDIO` debits are our own price on test wallets.

## Cleanup

All jobs deleted; both `qa-hlcut` users deactivated; the policy switch is back to `featureEnabled: false` (version
20; only that field was changed, another track's version 19 kept). Throwaway Postgres and Linux test containers
removed; temporary files in the live container removed.

## Open gaps

- L02: production image build (lead).
- L05: corpus runner (QA). L13: accessibility and load (QA).
- L15: `knowledge:build`, commit, CI (lead).
- Not run: a whole job after the glued-clock and tag fixes; a non-gaming Arabic source; the two-container production
  worker; a second video for the blind edge grade.
