# QA evidence - highlight-cut-edge-evaluator

Batch: highlight-cut-edge-evaluator
Date: 2026-12-01
Commits: not committed (left in the working tree for the lead)
Verdict: PARTIAL

Can Highlight Studio cut better on unscripted talk? An offline edge score over five Creative Commons videos, and
every promising option tried against it. **Result: the cutter is unchanged.** The only option that beat today on
videos it was not tuned on (word-level timing) cannot ship inside the cost and deployment limits. Numbers and the
decision: [ADR-247](../13-adr/adr-247-highlight-speech-pieces-and-forced-cuts.md), last section.

## Sources

yt-dlp `license` = "Creative Commons Attribution license (reuse allowed)" for all five (read 2026-12-01). Titles,
channels and links: `scripts/qa/highlight-cut-eval/fixtures/manifest.json`. `dev`: NASA Science Live Ep. 2 (31:46),
a TeachLab podcast (27:25). `held-out`: a software panel (22:32), a community panel (20:30), a science
conversation (37:50). Only text is in the repo.

## Held-out result (mean of the three videos, 0.35 s tolerance)

| Cutter                    | Edges inside a sentence | Clips with no such edge | Paired change, 95% interval                   |
| ------------------------- | ----------------------- | ----------------------- | --------------------------------------------- |
| Today                     | 40.3%                   | 39.9%                   |                                               |
| Pause rules (rejected)    | 38.8%                   | 41.1%                   | mid -1.4 [-5.3, 2.5], clips +1.2 [-3.8, 6.3]  |
| Word timing (not shipped) | 34.8%                   | 48.7%                   | mid -5.4 [-7.5, -3.2], clips +8.8 [5.3, 12.1] |

Word timing also lowers mid-sentence edges and raises clean clips on all five videos at 0.25, 0.35 and 0.5 s.
Without Whisper on either side (the product's speech-to-text on each side of 84 cuts, graded blind): today 20
sentence / 6 clause / 16 mid, word timing 28 / 5 / 9; better on 16 pairs, worse on 8, sign test p = 0.15.

## Money

Recorded provider spend: about 0.18 USD of the 3 USD cap. Transcripts of the five videos 0.112 (0.048 per source
hour), 8 s piece rebuild of two videos 0.053, the two-sided check 0.016, text-model verdicts about 0.0012, one
replay 0.0004. Truncated speech replies, which file-service did not record at the time, are not in it. **Change to
platform cost per source hour from this batch: 0** (no product code changed). Word timing would add 29 (beam 1) to
42 (beam 5) CPU core-minutes per source hour.

## Lanes

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                                                                                                                                               |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `node --test scripts/qa/highlight-cut-eval/score.test.mjs`: 6 pass, 0 fail. No product source changed, so no workspace spec changed                                                                                                                                                                                                                                                                              |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `eslint --max-warnings=0 scripts/qa/highlight-cut-eval/*.mjs` clean; `prettier --check` on the `.mjs` files and the manifest clean; `node --check` of `make-rows.mjs` in the container. No TypeScript workspace changed. The two `.py` files have no repo linter                                                                                                                                                 |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | No API changed. The real `transcribe-chunk` route was called by `make-rows.mjs`: 230, 227, 195, 164 and 285 calls for the five videos                                                                                                                                                                                                                                                                            |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No UI change                                                                                                                                                                                                                                                                                                                                                                                                     |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_APPLICABLE | No product behaviour changed                                                                                                                                                                                                                                                                                                                                                                                     |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | No route, permission or plan change                                                                                                                                                                                                                                                                                                                                                                              |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No UI change                                                                                                                                                                                                                                                                                                                                                                                                     |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | The order: at least three open unscripted videos, a defensible ground truth, options tried, keep only held-out wins. Five videos, three held out; truth checked blind on 60 edges (51 of 60 agree on mid or not; 20 of 21 `sentence` labels were sentence breaks); nothing shippable won, so nothing changed. No clip was watched or listened to                                                                 |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | From a clean read of the committed fixtures: today's table, the word-timing table (`align-rows.mjs`) and the `compare.mjs` intervals reproduce; two runs gave byte-identical JSON. Grading was by one reader (the agent), from text, not audio                                                                                                                                                                   |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Money section above. The launch label (ADR-237 item 12) is unchanged and still true, and the new numbers show fast panels are much worse than the one video measured before                                                                                                                                                                                                                                      |
| L11  | Regression (neighbouring features still work)                           | NOT_APPLICABLE | No file under any workspace `src/` changed by this batch; `git status` shows only other batches' edits there                                                                                                                                                                                                                                                                                                     |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED. The 20 compressed fixtures, which the scanner cannot read, were unpacked and searched for key, token, private-key and e-mail shapes: 0 matches. The service token stays inside the container and is never printed. Video text is only read as data; model and audio files were kept outside the repo; the downloaded model's own Python was read, never run |
| L13  | Performance and accessibility                                           | PASS           | Evaluator runs offline in under a minute. Local word times: 29 and 42 core-minutes per source hour (5 minutes of audio, 4 threads). Accessibility: no UI                                                                                                                                                                                                                                                         |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No UI string changed                                                                                                                                                                                                                                                                                                                                                                                             |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Updated: ADR-247, live CLAUDE.md, live service guide, this record. `knowledge:build`, commit and CI are the lead's                                                                                                                                                                                                                                                                                               |

## Findings

1. On two fast multi-speaker panels, **52% of today's clip edges are inside a sentence** and 64% to 71% of clips are
   forced or `HARD` cuts. The 21% reported before was one clear two-host show. Not fixed: no shippable option
   improved it.
2. The first ground truth was wrong and was rebuilt before any decision. Whisper without conditioning had mostly
   stopped punctuating (17 marks in 3,281 words on one video) and stretched words into silences; it read 70% of
   held-out edges as mid-sentence. A first held-out run happened on it. The pause rules chosen before that run were
   chosen again, unchanged, on dev only with the rebuilt truth, and scored held-out once more.
3. The sweep of the pause-alignment constants and the re-punctuation test were run on the first truth only; they
   were not repeated.
4. The word-timing gain was measured with faster-whisper `small` at beam 5 on English only.

## Open gaps

- L15: `knowledge:build`, commit, CI (lead).
- Owner decision: whether word-level timing is worth 29 to 42 CPU core-minutes per source hour plus a speech route
  the isolated worker can reach.
- Not measured: another language, scripts without spaces, smaller models or a forced aligner, timing only around
  candidate moments, and an audio (by ear) grade.
