# ADR-247: Highlight speech-to-text works in pieces, and a forced cut still falls at a pause

- Status: Accepted (2026-12-01). Built and tested on the dev stack; not deployed.
- Reason: about one clip edge in three still fell inside a sentence on unscripted talk
  ([ADR-237](adr-237-highlight-studio.md) item 9).
- QA: [highlight-cuts-long-video](../qa-evidence/2026-11-30-highlight-cuts-long-video.md).
- Narrows: ADR-237 item 9 and its "next step" consequence.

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
