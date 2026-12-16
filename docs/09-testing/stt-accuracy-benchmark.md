# Speech-to-text accuracy benchmark

An offline QA tool that measures how well the platform transcribes many languages and accents against known
reference text, so a change to the speech path (model order, prompt, hints, format handling) can be compared
before and after. It is a QA tool, not a service: nothing in `apps/` or `packages/` depends on it.

Code: `scripts/qa/stt-accuracy/`. Audio and results live in `.clawai-lab/stt-accuracy/` (git-ignored; never commit audio).

## What is in it

| File                       | Job                                                                                         |
| -------------------------- | ------------------------------------------------------------------------------------------- |
| `corpus.json`              | 75 original sentences, 15 groups x 5 (see below). Built by `corpus.src.mjs`.                |
| `synthesize.mjs`           | Turns the sentences into audio (our own read-aloud, or Gemini / OpenAI TTS directly).       |
| `transcribe-and-score.mjs` | Sends each clip to `POST /files/transcribe-text` and scores the text.                       |
| `score.mjs`                | Pure scoring: normalisation, WER, CER, numeric and brand error rates.                       |
| `__tests__/score.test.mjs` | `node:test` unit tests. Run `node --test scripts/qa/stt-accuracy/__tests__/score.test.mjs`. |

Groups: Arabic MSA, Arabic Egyptian, Arabic Gulf (dialect items are written as spoken), English US and UK, Spanish
Mexico and Spain, French, German, Hindi, Japanese, Mandarin, Turkish, Russian, Portuguese Brazil. Each sentence is
10-20 words, everyday speech, with prices, years, phone-like digits and place names; some carry Latin brand names
inside non-Latin text (`MG7`, `Audi A3`, `iPhone 15`). Tags: `numbers`, `codeswitch`, `dialect`, `place`, `everyday`, `brand`.

## How to run

1. Make the audio (git-ignored folder `.clawai-lab/stt-accuracy/audio/`):
   - `node scripts/qa/stt-accuracy/synthesize.mjs --per-language=2` goes through OUR stack with the admin QA account
     (accounts file line 4, read into memory, never printed). `--only=ar-msa,fr` narrows it; `--base=<url>` points at dev.
   - `--provider=gemini` (needs `GEMINI_API_KEY` in the shell) or `--provider=openai` (`OPENAI_API_KEY`) call the TTS
     provider directly, give several voices per sentence (`--voices=Kore,Puck`) and send a style prompt for the accent.
   - `--formats=native,mp3,webm` also writes mp3 and webm/opus (the format of a browser voice note). That needs ffmpeg on
     PATH or `FFMPEG_PATH`; without it the extra formats are skipped with a message.
2. Transcribe and score: `node scripts/qa/stt-accuracy/transcribe-and-score.mjs --label=before-fix`.
   Writes `.clawai-lab/stt-accuracy/results/<timestamp>.json` and prints a table per language/accent and per format.
3. Compare two result files by the `byGroup` array (same `key`, lower `errorRate` is better).

Production is allowed with a QA account, small volume only: about 100 clips of about 10 s, roughly 1 USD for a full
run, sequential (`--concurrency` is capped at 2). Do not load-test production. Do not run it against real user data.

## Our own TTS: what exists and what it limits

There is no standalone text-to-speech HTTP route. The only one is "Read aloud" on an assistant message
(`POST /chat-messages/:id/speech`, chat-service). So the `platform` provider sends one chat turn asking the model to
repeat the sentence, checks the reply is the sentence (within 5% error, else the clip is skipped, never scored), then
reads it aloud and downloads the audio file. Consequences: one voice and accent (the account's voice setting and the
admin's TTS_VOICE model), no per-clip accent control, one chat turn of cost per clip, and a reply that rewrites the
sentence makes a skipped clip. For several voices and accents use `--provider=gemini` or `openai` with a key.

## Scoring

- Normalisation: NFKC, lowercase, punctuation removed, digit separators (`3,500`) removed. Arabic: diacritics and tatweel
  removed, alef variants unified, `ى` to `ي`, `ة` to `ه`. Arabic-Indic, Persian and Devanagari digits become Latin.
- WER (word error rate, edit distance over words) for space-delimited languages; CER (over characters) for Japanese
  and Chinese. Rates are pooled over clips (errors / reference length), so long clips weigh more.
- Numeric error rate: digit tokens of the reference that are missing in the transcript. Phone digits split by spaces
  still match. **Limit:** number words are not converted, so "three thousand" for `3000` counts as an error.
- Brand error rate: Latin tokens with a letter (`mg7`, `audi`, `iphone`) in a non-Latin reference that are missing in the
  transcript (`MG 7` still matches). Not applicable to Latin-script sentences.

**Limit (2026-12-16):** `transcribe-and-score.mjs` calls `/files/transcribe-text`, which sends the plain instruction. It does NOT
exercise the voice-note accuracy features (hints, rules, model order, second listening). To measure those, upload the
clip with `POST /files/upload` and `sttLanguageHint`, read the stored transcript, score it with `score.mjs`, delete the file.

## Proposed pass bars (to be agreed by the owner)

| Group                                                  | Bar                    |
| ------------------------------------------------------ | ---------------------- |
| Arabic MSA and major European languages                | WER <= 15%             |
| Arabic dialects (Egyptian, Gulf)                       | WER <= 25%             |
| Code-switched items (Latin names in text)              | WER <= 20%             |
| Hindi, Japanese (CER), Chinese (CER), Turkish, Russian | 20% (no owner bar yet) |
| Numeric tokens, every group                            | error <= 5%            |

The table prints the average bar of the clips in a row and PASS or FAIL against it.

## What TTS can and cannot prove

TTS proves the harness, the route, the formats and the regression direction on clean, careful speech. It does not
prove accuracy on people. Synthetic accents are approximations (a "Gulf" voice is often a Modern Standard voice with a
style prompt), there is no background noise, no phone codec, no hesitation, no real code-switching rhythm, and one
engine's pronunciation of a brand name is not how a speaker says it. A good TTS score is a floor, not a promise.
Real dialect, noisy-phone and code-switched speech needs real recordings.

## Adding real recordings later

Put them in `.clawai-lab/stt-accuracy/real/` (private, never committed): an audio file `<lang>__<name>.<ext>` and a
reference `<lang>__<name>.txt` next to it holding the exact spoken words (`ar__cairo-taxi-01.m4a` plus `.txt`). Run
`transcribe-and-score.mjs --include-real`. Get the consent of every speaker, and do not record other people's calls.
Public datasets worth evaluating, **licences, sizes and terms must be checked by a person before any use**: FLEURS
(read speech in about 100 languages) and Mozilla Common Voice (crowd-read, many accents). Neither is bundled or downloaded
by this tool.

## Safety

Every clip goes through the same route and scan as a voice note (`POST /files/transcribe-text`, rule 73), nothing is
stored by the route, and each read is billed to the QA account. The scripts never print or write the account, a token or
a key. The accounts file and `.clawai-lab/` are git-ignored.
