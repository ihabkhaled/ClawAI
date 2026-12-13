# ADR-247: Highlight speech-to-text works in pieces, and a forced cut still falls at a pause

- Status: Accepted (2026-12-01). Built and tested on the dev stack; not deployed. Amended 2026-12-01 twice: a
  repeatable edge score over five videos (the cutter did not change), then **word timing by forced alignment,
  built** (last section).
- Reason: about one clip edge in three still fell inside a sentence on unscripted talk
  ([ADR-237](adr-237-highlight-studio.md) item 9).
- QA: [highlight-cuts-long-video](../qa-evidence/2026-11-30-highlight-cuts-long-video.md),
  [highlight-word-timing](../qa-evidence/2026-12-01-highlight-word-timing.md).
- Narrows: ADR-237 item 9 and its "next step" consequence.
- See [ADR-303](adr-303-highlight-quality-speech-moments-research.md) for the second speech chain (`speechClip`) and the clip re-hear.

## Context

Speech-to-text gives no word times, so a full stop inside a chunk is placed by matching it to a measured
pause, expecting it at its share of the chunk's letters. Measured on a 31:46 unscripted NASA show
(Creative Commons), with a check that needs no timestamps: the 8 s before a cut and the 8 s after it are
transcribed on their own, and the cut is in place when the first ends with the sentence it closes and the
second starts with the next one.

| Places the cutter calls clean (29 s chunks) | Count | Right on both sides | Wrong on both sides |
| ------------------------------------------- | ----- | ------------------- | ------------------- |
| All                                         | 176   | 54%                 | 27%                 |
| Within a few seconds of a chunk edge        | 61    | 64%                 | 10%                 |
| Far from any chunk edge                     | 115   | 49%                 | 37%                 |

So the root cause is placement: in free speech the speaking rate is uneven, the expected second drifts, and
the full stop is matched to the wrong pause. A chunk edge is a second that is known. With pieces of at most
12 s cut at pauses the same check gave 66% right and 15% wrong on both sides.

Shorter pieces alone are not enough, because speech-to-text ends each piece as if it were a whole text:

1. In 93 of 216 piece joins the next piece **started in lowercase**: the transcript itself says the
   sentence went on.
2. A piece with **no full stop** hit two rules written for a transcript without any punctuation: a join with
   a pause on both sides was a sentence end (every join cut at a pause has one), and a 700 ms hesitation
   inside the piece was one too.
3. A join needed no minimum silence, while a boundary inside a piece needs 300 ms.
4. A cut on a pause under 450 ms was wrong on both sides 32% of the time, about 9% for longer pauses.

## Decision

1. **TRANSCRIBE sends each chunk in pieces** of at most 12 s, cut in the middle of the longest pause at
   least 5 s in, measured on the chunk's own audio (1.5 s overlap without one). The unit plan does not
   change; a piece is one transcript row numbered `10000 + chunk * 10 + index`, apart from the older
   one-row-a-chunk numbers. Neighbours are found by start time, so a job resumed across the deploy stitches.
2. A unit is done when every piece was heard. A busy piece is asked once more before the unit retries. On
   the unit's **last try** a minority that stays unheard is left as a gap and the rest is kept: on a real
   98 minute stream the provider blocked one piece as `RECITATION` every time, and all-or-nothing lost the
   whole chunk.
3. **The gateway's speech ceiling counts pieces**: at most one each 5 s of source plus one a chunk, four
   attempts each. This ceiling is what bounds the platform-paid speech calls of a taken-over worker (with
   the daily platform budget); it is higher than before, because there are more calls.
4. **A join is not a sentence end** when the next piece starts in lowercase (scripts with letter case), when
   it has no full stop in a punctuated transcript, or when the silence from word to word is under 300 ms.
   A silence of 1 s or more is still a boundary.
5. **Pause-only splitting needs an unpunctuated transcript** (under 20% of chunks with a full stop), not an
   unpunctuated piece.
6. The cutter **prefers a pause of 450 ms or more** over a shorter one up to 3 s further away.
7. **A cut that must fall in speech falls at a measured pause** (or one real sentence edge and one pause),
   never at the raw timestamp, which chopped words. It stays marked `midSpeech`, so any clean proposal still
   beats it.

## Measured result

The real cutter around one moment a minute (28 clips, 20 to 60 s) on the same show. Every edge's audio was
transcribed on each side, the two engines' edges were shuffled and graded without knowing which engine made
them.

| Edges                          | Before | After |
| ------------------------------ | ------ | ----- |
| A clean sentence break         | 62%    | 71%   |
| Inside a sentence              | 25%    | 21%   |
| Clips clean at both ends       | 39%    | 57%   |
| Clips with no mid-sentence end | 57%    | 61%   |

**Honest limits.** One video, and the rules were found on it. Graded by one reader (the agent that wrote the
change), blind to the engine. Two automatic scores against faster-whisper-small disagree with each other:
the position check rose (31% to 46% of clips right at both ends) while "whisper also wrote a full stop there"
fell (38% to 29%), because the two models punctuate free speech differently. About one edge in five still
falls inside a sentence on unscripted talk, so the launch label (ADR-237 item 12) stays.

## Cost

Speech-to-text is priced per second of audio, so calls grow much more than money. Same audio, same day, same
rate card: 29 s chunks, 79 calls, 0.042 USD per source hour; pieces, 217 calls, 0.049 USD per source hour.
That is about +0.007 USD per source hour (+16% of speech-to-text only). The real long jobs are in the QA
record. The user's price does not change. TRANSCRIBE takes more wall-clock time (more calls, two pieces of a
unit at once).

**Noisy audio costs more.** On a real Arabic gaming stream, `gemini-2.5-flash-lite` repeats itself on music
and game sound until the output ceiling (`MAX_TOKENS`), and the next model answers. The rate per call was
about the same (29 s chunks 2 of 21, pieces 10 of 75 on the same 10 minutes), but there are more calls, and
the ceiling has a fixed 1,024 token headroom. Recorded cost rose 21% (7,417 to 8,955 micro-USD per 10
minutes). file-service does not record what the truncated attempts cost; adding their ceiling as an upper
bound gives about +62% (about 0.054 to 0.088 USD per source hour) on that audio. Clear speech had almost
none (3 fallbacks in 230 calls). Open: record truncated attempts, and a smaller headroom for short chunks
(both file-service). Over the whole 98 minute stream the recorded speech-to-text came to about 0.053 USD per
source hour, and at most about 0.105 with the truncated attempts counted at their ceiling.

## The long jobs (2026-11-30 and 2026-12-01)

| Source                                                              | Result                                      | Platform speech-to-text                  |
| ------------------------------------------------------------------- | ------------------------------------------- | ---------------------------------------- |
| NASA Science Live Ep. 2, 31:46, English (CC BY)                     | Completed, 10 clips, 0.84 of 0.93 approved  | 230 calls, 2,020 s, 0.025 USD            |
| An Arabic gaming live stream, 98:34 (the owner's test video), run 1 | Failed at JUDGE while chat-service was down | 709 calls, 0.085 USD (truncations extra) |
| The same stream, run 2                                              | Completed, 10 clips, 1.81 of 1.84 approved  | 724 calls, 0.087 USD (truncations extra) |

NASA edges, graded the same way: 15 of 20 clean breaks, 2 clause breaks, 3 mid-sentence (two of them one
point shared by two clips). Run 2 survived a restart of the PC in RENDER: it resumed with 4 clips left, with
no second charge. It also showed what the next fixes closed:

- six chunks each had one piece the provider blocked on every try; each now keeps its other pieces;
- a fake clock glued together ("00:0100:0200:03…") passed the cleanup and was **burned into one clip's
  captions**; a glued run is now a clock by itself;
- one Arabic tag came back half Arabic, half Devanagari; a tag mixing two non-Latin scripts is dropped.

Replaying the new code over run 2's 632 stored rows and its tags changed exactly the 2 rows with a glued
clock and dropped exactly that tag.

## Rejected

- Local faster-whisper word times: free, but one CPU took about 12 s for 8 s of audio on the dev PC, the
  isolated worker cannot reach it, and it is only deployed with the local-AI profile.
- Asking Gemini for timestamps in the prompt: it already wrote fake clocks into plain transcripts.
- A second pass only around clip edges: the cutter needs the places before it knows the edges, and a second
  stage would add spend the estimate does not name.
- Dropping pauses under 450 ms: it removed too many places; the preference keeps them for when nothing
  better fits.

## Consequences

- About three times the transcript rows; the candidate stage reads up to 6,000.
- More calls to the speech provider per job, so provider rate limits are met sooner.
- No migration, no new env var, no file-service change. Deploy `live-service` and recreate
  `highlight-worker` together (same image).

## Amendment 2026-12-01: five videos, a repeatable score, and no change to the cutter

Items 1 to 7 stay as built. Every option tried here either failed on videos it was not tuned on or cannot ship
inside the cost and deployment limits. QA:
[highlight-cut-edge-evaluator](../qa-evidence/2026-12-01-highlight-cut-edge-evaluator.md).

### The evaluator

`scripts/qa/highlight-cut-eval/` runs the real cutter over stored transcripts of five unscripted Creative Commons
videos and scores every edge. It is offline, free and gives the same output every run:

```bash
node --experimental-transform-types scripts/qa/highlight-cut-eval/evaluate.mjs --json today.json
node scripts/qa/highlight-cut-eval/compare.mjs today.json other.json   # paired 95% interval
node --test scripts/qa/highlight-cut-eval/score.test.mjs
```

`--highlights <dir>` scores another copy of the cutter's sources. Rules may be tuned on the two `dev` videos only
(NASA, and a two-person podcast); the three `held-out` ones (a software panel, a community panel, a science
conversation) are only scored. Only `make-rows.mjs` spends money, to rebuild the transcripts (platform
speech-to-text, 0.048 USD per source hour on these five).

**Ground truth.** Word times come from faster-whisper `large-v3-turbo`. A sentence end is voted by two sources:
that model's punctuation, and a local punctuation model (`punct_cap_seg_47_language`, Apache-2.0) that reads only
the bare words. **Sentence** = both agree (or 1.5 s of silence), **one** = one of them, **mid** = no mark from
either. A cut may be 0.35 s from the word gap (0.25 s and 0.5 s are also reported). Checked by hand on 60
held-out edges, shown without punctuation and graded before the labels were opened: mid or not mid agreed on 51
of 60, and of the 21 edges labelled `sentence` 20 were sentence breaks, 1 a clause break, none mid-sentence.

**Two traps the first truth fell into.** With `condition_on_previous_text=False` Whisper mostly stopped
punctuating (17 sentence marks in 3,281 words on one video), and without its voice filter it stretched
words into the silence before them. That truth read 70% of held-out edges as mid-sentence. Everything below uses
the rebuilt one; check the mark count before trusting a new video.

### Today's cutter

| Video                        | Role     | Sentence | One source | Clause | Mid-sentence | Clips with no mid edge |
| ---------------------------- | -------- | -------- | ---------- | ------ | ------------ | ---------------------- |
| NASA Science Live (31:46)    | dev      | 41.8%    | 30.0%      | 7.4%   | 20.8%        | 63.9%                  |
| Teaching podcast (27:25)     | dev      | 29.3%    | 33.8%      | 13.8%  | 23.1%        | 60.5%                  |
| Software panel (22:32)       | held-out | 26.8%    | 11.5%      | 9.7%   | 52.0%        | 27.0%                  |
| Community panel (20:30)      | held-out | 29.3%    | 14.9%      | 3.6%   | 52.2%        | 22.2%                  |
| Science conversation (37:50) | held-out | 47.5%    | 30.1%      | 5.9%   | 16.6%        | 70.6%                  |

About one edge in five inside a sentence holds on clear two-person talk. **On a fast panel with several speakers
it is one edge in two**, which no earlier measurement showed. The cause is how few places there are: the cutter
has a clean place beside only 14% to 31% of real sentence ends, and on the two panels one in three of those
places is itself mid-sentence. 64% and 71% of their clips are forced or `HARD` cuts.

### Options tried

Differences are against today, in percentage points, at 0.35 s. Negative is better for mid-sentence.

| Option                                                                                                                   | Dev: mid / clips with no mid | Held-out                                                 | Verdict                   |
| ------------------------------------------------------------------------------------------------------------------------ | ---------------------------- | -------------------------------------------------------- | ------------------------- |
| Longer-pause preference: cost graded up to 900 ms, estimated places dearer than piece edges, 900 ms silence is a place   | -3.4 / +6.6                  | -1.4 [-5.3, 2.5] / +1.2 [-3.8, 6.3]; sign flips at 0.5 s | Rejected: noise           |
| 22 values of 13 pause-alignment constants (first truth, pause rules on)                                                  | none better by 1 point       | not run                                                  | Rejected                  |
| Pieces of at most 8 s                                                                                                    | +0.3 / -0.3; fewer places    | not run                                                  | Rejected; +7.6% to +10.6% |
| A text model (`gemini-2.5-flash-lite`) says yes or no to each place                                                      | +0.3 / -0.8 alone            | not run                                                  | Rejected; about +3% cost  |
| Re-punctuating the transcript with the local punctuation model (Whisper-only truth, first truth)                         | +5.3 / -6.5                  | not run                                                  | Rejected                  |
| **Word-level timing**: the product's own full stops given exact times from a second local model (faster-whisper `small`) | -7.3 / +11.4                 | **-5.4 [-7.5, -3.2] / +8.8 [5.3, 12.1]**                 | Works; not shipped        |
| Word-level timing plus the pause rules                                                                                   | -9.1 / +15.2                 | -4.6 [-8.4, -1.1] / +5.9 [1.5, 10.8]                     | Worse than timing alone   |

The 8 s and text-model rows are the pause-free comparison on dev; with the pause rules added they did not change
the outcome. The pause rules are the lesson: a gain of 3 points with a clear interval on dev was nothing on new
videos.

**Word-level timing is the only thing that helps on every held-out video** (mid-sentence 52.0% to 46.8%, 52.2% to
46.0%, 16.6% to 11.7%), at all three tolerances (-4.6 to -5.4 mid, +7.9 to +8.8 clips). `align-rows.mjs`
reproduces it. The aligner and the truth are both Whisper, so it was checked without either: on 42 held-out places
where the two engines cut more than 0.5 s apart, the product's own speech-to-text transcribed 8 s on each side
and the 84 cuts were graded blind. Today: 20 sentence breaks, 6 clause, 16 mid-sentence. Timed: 28, 5, 9. Timed
was better on 16 pairs and worse on 8 (sign test p = 0.15, so this check alone proves the direction only).

**Why it is not shipped.**

- Cost: faster-whisper `small` int8 took 29 core-minutes per source hour at beam 1 and 42 at beam 5 (measured on
  5 minutes, 4 threads; the gain was measured at beam 5). Any ordinary price for that CPU is well over +10% of
  about 0.05 USD per source hour. On an owned server it is no new bill but real capacity beside chat and renders.
- Reach: `highlight-worker` is isolated and cannot call local speech, which exists only with `CLAW_LOCAL_AI`; it
  also needs a word-times route in file-service. None of that is a cutter change.
- Not measured: another language, scripts without spaces, `base` or `tiny` models, a forced aligner, and timing
  only the stretches around candidate moments (cheaper on long sources).

**Open, for the owner:** whether to spend that CPU. It is the only measured way past today's result. The launch
label stays either way.

## Amendment 2026-12-01 (second): word timing by forced alignment, built

This answers the amendment above ("only word timing helps, but it costs too much and the worker cannot reach local
speech"). A **forced aligner** does not need to transcribe: it places the transcript's own words on the audio
TRANSCRIBE already holds. A small CTC model does that on the worker's own CPU, so there is no new speech route and
no provider call. QA: [highlight-word-timing](../qa-evidence/2026-12-01-highlight-word-timing.md).

### What was tested (same evaluator, 0.35 s, held-out mean of three videos)

Differences are against today, in percentage points, with the paired 95% interval.

| Option                                                                                | Mid-sentence edges     | Clips with no mid edge | Verdict                     |
| ------------------------------------------------------------------------------------- | ---------------------- | ---------------------- | --------------------------- |
| Whisper `small`, whole video (previous study, reproduced)                             | -5.4 [-7.5, -3.2]      | +8.8 [5.3, 12.1]       | Over the cost cap           |
| Whisper `small`, only around today's two edges, +-5 to +-20 s, edge snapped or recut  | -2.2 to -4.5           | +3.1 to +6.9           | Half the gain               |
| CTC aligner, only around today's two edges, same windows                              | -3.4 to -6.1           | +4.7 to +8.2           | Part of the gain, more code |
| **CTC aligner, whole video, only rows with a full stop inside** (built, product code) | **-9.3 [-13.2, -5.8]** | **+13.5 [8.3, 19.8]**  | **Built, on by default**    |

The windows rows are simulations from full-file word times, so the Whisper ones are optimistic (a model that hears
only a window hears less context). The CTC ones are not: it aligns one row at a time either way. **A speech
provider that returns word times was not tested:** the two connectors that offer it (OpenAI, Groq) are denied by
owner decision, and no new key or provider was allowed.

### Result of the built code

The compiled manager, aligner service and forked aligner process produced the stops
(`product-stops.mjs`; stored as `fixtures/<id>.stops.json.gz`, numbers only), then
`evaluate.mjs --word-stops` scored them. No parameter was tuned on any video: the split rules are the previous
study's `align-rows.mjs` rules, and the model was run once.

| Video                | Role     | Mid-sentence edges | Clips with no mid edge | Sentence (both sources) |
| -------------------- | -------- | ------------------ | ---------------------- | ----------------------- |
| NASA Science Live    | dev      | 20.8% to 13.9%     | 63.9% to 73.0%         | 41.8% to 44.8%          |
| Teaching podcast     | dev      | 23.1% to 16.5%     | 60.5% to 71.8%         | 29.3% to 31.2%          |
| Software panel       | held-out | 52.0% to 43.7%     | 27.0% to 39.7%         | 26.8% to 31.3%          |
| Community panel      | held-out | 52.2% to 38.2%     | 22.2% to 40.0%         | 29.3% to 40.4%          |
| Science conversation | held-out | 16.6% to 11.0%     | 70.6% to 80.5%         | 47.5% to 52.2%          |
| **Held-out mean**    |          | **40.3% to 31.0%** | **39.9% to 53.4%**     | **34.5% to 41.3%**      |

At 0.25 s and 0.5 s the held-out change is -7.1 / +8.5 and -10.0 / +16.6; every video improves on both measures at
all three tolerances. The truth is Whisper-based; this aligner is not, so the shared-model bias of the Whisper
option is gone. On fast panels more than a third of edges can still fall inside a sentence: **the launch label
(ADR-237 item 12) stays.**

### Cost

Measured with the compiled product code in a container with the production worker's limits (2 CPUs, 3 GiB, no
network), on an Intel i7-14700KF, one thread: **147 CPU-seconds per source hour (2.45 core-minutes)** over the five
videos, 1.0 to 3.2 core-minutes by video; 383 pieces, 605 stops, the same stops as in the dev container. Peak memory
of the whole container 842 MiB. It adds at most about 2.5 minutes of single-core work per source hour to TRANSCRIBE.
No provider call, no new charge to any user, no change to the user's price.

**Stated price: 0.05 USD per vCPU-hour** (an on-demand cloud price, high for an owned server).

| Per source hour                                  | CPU cost   | Of speech-to-text alone (0.049 USD) | Of all platform cost on the real job (0.13 USD) |
| ------------------------------------------------ | ---------- | ----------------------------------- | ----------------------------------------------- |
| Average of the five videos (147 CPU-s)           | 0.0020 USD | +4.2%                               | +1.6%                                           |
| The dearest video (3.2 core-minutes)             | 0.0027 USD | +5.5%                               | +2.0%                                           |
| Every piece aligned (computed: 147 / 0.42 share) | 0.0049 USD | +9.9%                               | +3.7%                                           |

All are within the +10% cap, even against speech-to-text alone. **Honest limit:** a cloud vCPU is often slower than
this desktop core. Against speech-to-text alone, average content stays under the cap up to a CPU 2.4 times slower;
content with a full stop in every piece has almost no room. The production host was not measured.

### How it is built

1. In TRANSCRIBE, after a unit's pieces are heard, `HighlightWordTimingManager` aligns each piece that has a full
   stop between two words (42% of the audio on these five videos, 18% to 55% by video). Its other rows have no stop
   to place, so skipping them changes nothing.
2. The model is wav2vec2-base-960h, int8 ONNX (Apache-2.0, Meta AI; ONNX export `Xenova/wav2vec2-base-960h`,
   revision `a19f851b`, SHA-256 `cd5040c1...cea5058`), 95 MB, run by `onnxruntime-node` 1.31.1 (MIT, published
   2026-10-26). It gives one score per letter per 20 ms; code finds the best path through the row's own letters
   (CTC forced alignment, `highlight-ctc-align.utility.ts`).
3. The stops are stored on the row (`highlight_transcript_segments.word_stops`, nullable,
   migration `20261201220000`). Each stop counts the words **after** it, so the stitch that removes repeated words
   from the front of a row cannot move it. `highlightSentenceLines` and `highlightMeasuredPauses` split such a row
   at its stops; no cutter rule changed. A stop that does not fit the row is ignored.
4. **Isolation.** The model runs in its own child process, started with an **empty environment** (the worker token
   never reaches it), one CPU thread, one piece at a time, output dropped (it could carry transcript text). It
   receives decoded samples and words and returns times. No network is needed: the model is in the image,
   checksum-verified at build (rules/72); the worker has no route out. A native crash ends only that process.
5. **Fallback.** Switch off, another language, non-Latin text, no model file, a crash, 30 s on one piece, 60 s on
   one unit, or words that do not fit: the row is stored as before and cut as before. After three failures in a row
   it rests 10 minutes. The process exits after 60 s idle, which frees its memory. It never fails a unit and never
   changes the transcript text.
6. **Switch.** `wordTimingEnabled` in the Highlight policy (admin screen, 13 locales). **Absent means on.** It is
   written only when an admin touches it, because an older release refuses a policy version with a key it does not
   know (same rule as the added numbers).
7. **English only.** The model reads English; it is the only language measured. A row labelled otherwise, or whose
   letters are under 90% Latin, is not aligned. Other languages need a multilingual aligner with a licence that
   allows commercial use (Meta's MMS alignment model is CC-BY-NC, so it is not usable) and their own held-out score.

**One bug only the real run showed.** Node's `child.send()` answers `false` for a large message that is still
delivered; one piece's audio is hundreds of kilobytes, so the first version counted every piece as failed and
rested. The fake process in the unit tests answered `true`. Fixed (the send callback decides), with a spec.

### A real local job (2026-12-01)

The held-out community panel (20:30, CC BY) on the dev stack: completed, 5 of 5 clips, 43 of 153 rows got 56 stops,
every eligible piece aligned. Platform cost: speech-to-text 0.0171, vision 0.0267, research 0.0009 USD (about 0.13
USD per source hour in all). Cutting all 15 of its candidate moments again from the job's own rows, with and without
the stored stops: mid-sentence edges 12 to 7 of 30 at 0.35 s (9 to 2 at 0.5 s), clips with no mid-sentence edge 5
to 9 of 15 (8 to 13). The moments were re-aimed from each candidate's stored cut, and one video proves nothing by
itself. No clip was watched or listened to.

### Not measured

Another language, an audio-by-ear grade, the production server's CPU speed, and a bigger aligner.

### Deploy and rollback

Deploy `live-service` (it runs the migration) and recreate `highlight-worker` (same image). The image grows by
about 0.2 GB (model 95 MB, Linux onnxruntime libraries; the Windows and macOS ones are deleted in the build).
Turning the switch off needs no deploy. A rollback to an older image keeps working (it never reads the column), but
it refuses a policy version that holds `wordTimingEnabled`: roll the policy back first.

## Amendment 2026-12-13: speech hints and a speech model chain

**Why.** A production job (98 minutes of Egyptian Arabic, a Fortnite live) sent 12-second pieces to file-service. Gemini had no credit, so OpenAI's gpt-4o-mini-transcribe heard them with no language and no context: Azerbaijani lines and garbled game words. No caller sent `languageHint` and the service never used it.

**Decision.** `transcribe-chunk` accepts and uses `languageHint` (ISO-639-1), a new bounded `context` (600 characters, cleaned, never logged, given to the model as data) and a new `models` list (at most 3, audio-capable GEMINI or OPENAI entries tried first). live-service builds them in the API role only: the language from the title's own script (never the output language), the context from the title and the brief's terms (`highlightBriefTerms`), the models from the optional policy chains `platformModelChains.speech` and `speechClip` (strict schema, never seeded, no migration, audio-checked on save). `speechClip` has no caller yet.

**Consequences.** Deploy file-service before live-service (strict DTO: an older file-service answers 400). Roll the policy back before an older live-service (it refuses the new keys). A non-audio speech entry is refused as `UNKNOWN_MODEL`; there is no `NOT_AUDIO` code. OpenAI's `prompt` can be echoed on silent audio; not mitigated. A first pass has no brief terms (RESEARCH runs later). Not measured on real audio: this change is tested on fakes only.
