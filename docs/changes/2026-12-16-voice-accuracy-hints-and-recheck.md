# Higher speech-to-text accuracy for voice notes and video notes (2026-12-16)

1. **What was wrong.** Voice notes and video tracks were sent with one generic instruction: no spoken language, no
   background, no rule for names. Stored notes of an Egyptian-Arabic speaker mixing English showed it: "Audi A3" in Latin
   in one note and in Arabic letters in another, "MG7" Latin versus "ال ام جي 7", "Chevrolet Optra" heard as "اوبرا",
   numbers like "423 ولا 370" never checked. The hint machinery existed only on the live chunk route.
2. **Hints on the upload and video path.** `POST /files/upload` takes optional `sttLanguageHint` (BCP-47, e.g. `ar-EG`)
   and `sttContext` (title, recent thread text). They ride the two job messages as optional fields (an older peer
   ignores them). The context is cleaned (links, markup, control characters), bounded by `file.stt.contextMaxChars`,
   delimited as data in the prompt and never logged. `ar-EG` becomes "Egyptian Arabic". OpenAI and the local container get
   `language` and `prompt`.
3. **Rules in the prompt** (audio and video): English brand and model names stay in Latin script and are spelled the same
   way every time, numbers as digits, never translate, do not invent words, `[unclear]` instead of guessing, fewer
   fillers. `file.stt.hintsEnabled` off returns to the old instruction.
4. **A stronger first model for hard languages.** Arabic, Persian, Hindi, Thai and other dialect-heavy or low-resource
   languages start with `gemini-2.5-flash`; the rest keep `gemini-2.5-flash-lite` first. Both are settings, used only
   when the audio catalogue holds them.
5. **A second listening for risky notes.** Numbers, Latin names inside Arabic, `[unclear]`, a very short or repeating
   answer or the wrong script score the transcript. At the threshold (0.35, one sign) one more call listens again with a
   different Gemini model. The correction replaces the first transcript only if it changed nothing but the risky spans;
   any failure keeps the first transcript. Cost: up to about 2x on those notes (owner approved).
6. **Normalised audio.** A voice note is re-encoded as 16 kHz mono with even loudness through the guarded ffmpeg
   wrapper, after the scan, from the stored bytes, never stored. A failure sends the original.
7. **Sixteen new `file.stt.*` settings** (see the service guide, "Speech accuracy"), including the six old transcription
   constants (timeouts, call caps, backoff, cooldown, audio byte cap) with today's values as defaults.
8. **Not done, and why.** The composer (frontend) must send the two upload fields; chat-service is not on this path.
   Chunked upload and `upload-internal` carry no hint. The registry has no list or map type, so the dialect table and
   the hard-language members are code data. The three model settings do not have the shared `ModelPicker` in the admin
   screen yet (rule 71). Four constants (capability cache, connector timeout, candidates per provider, local probe
   timeout) stay baselined constants.
9. **Tests.** `stt-hints.utility.spec.ts`, `stt-risk.utility.spec.ts`, `stt-model-order.utility.spec.ts`,
   `stt-normalize-args.spec.ts`, `transcription-accuracy.spec.ts`, `file.settings.spec.ts`.
