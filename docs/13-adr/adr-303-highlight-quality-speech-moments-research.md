# ADR-303: Highlight Studio hears the video in its own language, looks at more moments and checks every caption

- Status: Accepted (2026-12-13, the owner's 12 decisions of that day). Built and unit-tested in the main working tree, in
  slices. **Not deployed. Live proof pending** (local dev stack, then production: the 30-clip Fortnite job again, the
  4.5 hour video and an English video; no YouTube upload).
- Amends: [ADR-237](adr-237-highlight-studio.md) (shortlist size, sweep rate, close look, per-clip research, judge images, the
  estimate's platform lines) and [ADR-247](adr-247-highlight-speech-pieces-and-forced-cuts.md) (speech hints, the second
  speech chain, the clip re-hear). It changes no money rule of [ADR-250](adr-250-unusable-model-replies-are-the-platforms-cost.md)
  or [ADR-257](adr-257-highlight-jobs-use-the-daily-token-allowance.md).
- Rules: [rule 71](../../rules/71-admins-choose-models-from-the-shared-picker.md),
  [rule 73](../../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md),
  [rule 76](../../rules/76-business-and-operational-numbers-are-registry-settings.md),
  [rule 77](../../rules/77-work-lands-in-small-slices.md).
- Runbook: [runbook-highlight-speech-chains](../11-runbooks/runbook-highlight-speech-chains.md).

## Context

The owner's own job was the evidence: a 98-minute Fortnite live in Egyptian Arabic, 30 clips asked, 12 delivered.

- **Speech was heard blind.** The Gemini key had no credit (402, about 50 times), so file-service walked on to OpenAI
  `gpt-4o-mini-transcribe`. Nobody sent a language and the instruction held no context: the model returned lines in
  Azerbaijani and garbled game words. `languageHint` had been in the request contract since ADR-221, but no caller sent it
  and the service never used it.
- **The wrong words reached the screen.** One heard line was "translated" into an Arabic sentence nobody said and burned into
  clip 1. Caption cues lasted 4 to 10 seconds, so a cue named words the viewer had not heard yet.
- **Too few moments were judged.** The shortlist was `max(clips, min(3 x clips, 60))`, so 30 clips got 60 candidates. The
  judges scored them about 38 out of 100 on average and 48 fell below the floor, hence 12 clips of 30. The sweep sheets held
  one frame a second, 16 s a sheet.
- **A model refusal changed the quality silently.** OBSERVE fell to a cheaper model and one judge was replaced, which is the
  designed fallback (ADR-255), but nothing let an admin say which model must hear the audio.

## Decision

1. **Speech hints, end to end (slice S1).** file-service `POST /internal/files/transcribe-chunk` accepts three more optional
   fields: `languageHint` (it was already there; now used), `context` (at most 2,400 characters on the wire, cleaned to 600:
   control, format and angle-bracket characters removed) and `models` (at most 3 `{ provider: GEMINI|OPENAI, model }`).
   Gemini gets the language and the context as tagged data inside the instruction, and the instruction says they are data,
   never orders. OpenAI gets `language` only when the primary subtag is a two-letter ISO 639-1 code (`pt-BR` becomes `pt`)
   and the context as `prompt`. `models` are tried first, only when the catalogue says they accept audio, then the normal walk
   continues; the ceiling of 4 provider calls is unchanged. With none of the three the request is byte for byte what it was.
2. **Two optional speech chains in the Live policy.** `platformModelChains.speech` hears the whole video;
   `platformModelChains.speechClip` re-hears a chosen clip for its captions. Both are optional, never seeded and written by no
   migration, so an install that never sets them behaves as before. They are chosen in `/admin/highlights` with the shared
   `ModelPicker` (rule 71) and checked on save against connector-service's catalogue: audio-capable and on GEMINI or OPENAI.
   The owner's choice, set by hand on production after deploy: Gemini Flash-Lite for the whole video, Gemini Flash for clips.
3. **The API role builds the hints, the worker sends none.** The gateway reads the language from the stored research brief
   (`eventLanguage`, else `sourceLanguage`), else from the script of the job title; it never uses the user's output language,
   which is the language the clips are written in, not the one spoken. The context is "Title: ..., Terms: ..." from the brief's
   names and glossary through `highlightBriefTerms` (`research/utilities/highlight-brief-terms.utility.ts`), at most 600
   characters. A first pass has no brief, because RESEARCH still runs after TRANSCRIBE: the term seam exists and is used by a
   continued job and by the clip re-hear, **the stage reorder the owner asked for (research before speech) is not built in this
   wave**.
4. **Caption pipeline order (slice S3).** words, then a screen, then a correction, then translation, then short cues.
   The screen drops a line in a script the clip is not spoken in and an unintelligible line, and a dropped line is never
   translated (owner answers 3 and 4). The correction is one platform TEXT-chain call per clip that may only fix a misheard
   word from the title, the research glossary and the neighbouring lines, or mark a line to drop; every item of its reply is
   checked and anything unexpected keeps the heard line. A failed correction renders the heard lines and the track says so
   (DEGRADED). Cues are cut to about 3 seconds at measured silences (owner answer 11).
5. **Per-clip research (slice S2).** COPY gains a `research:R` unit for the best clips: one web search and one platform TEXT call
   (gateway operation `COPY_CLIP_RESEARCH`) that produce a cited fact sheet and SEO keywords, fed into the copy prompt. A fact
   survives only when it quotes a cited source word for word. Every failure ends the unit with no sheet, which is today's copy.
6. **More moments, looked at twice (slice S4a).** The shortlist is `max(clips, min(clips x candidatesPerClip, maxCandidates))`,
   5 a clip up to 150 by default, both optional policy keys (bounds 1 to 10 and 1 to 300). The sweep runs at 2 frames a second.
   Each shortlisted candidate gets a close look, an 8-frame contact sheet cut from the kept source by the guarded ffmpeg wrapper
   with no model call and no charge. A judge that sees images receives both sheets for each of its 8 candidates per call: up
   to 16 images and 4 MiB (the live-service constants `HIGHLIGHT_MODEL_MAX_IMAGES` 16 and `HIGHLIGHT_MODEL_MAX_TOTAL_IMAGE_BYTES`
   4 MiB, mirrored in chat-service's internal generate limits).
7. **Each chosen clip is heard again (slice S5).** The worker cuts the clip's range from the source into pieces of at most 12 s
   at measured pauses, sends them through the gateway with the `speechClip` chain (the body carries a clip marker and the audio,
   nothing else), and RENDER captions the stored result. The pieces are booked under TRANSCRIBE as platform costs. A piece not
   heard answers `null` and the clip is captioned from the stored transcript.
8. **Fewer clips than asked: the rest are "maybe" (slice S4b).** Judged candidates that selection rejected are
   listed with their score (`GET /highlights/jobs/:id/maybes`) and rendered only when the user picks one
   (`POST /highlights/jobs/:id/maybes/:candidateId/pick`, which reopens RENDER and FINALIZE, never COPY). The routes, the job-view
   "Maybe clips" list and the two admin fields for the shortlist keys exist and are unit-tested; none has run on a real job.
9. **The estimate shows the deeper steps (slice S6).** The estimate gains platform lines for the clip research,
   the caption correction, the clip re-hear and the denser sweep, priced from the first model of the `text`, `vision` and
   `speechClip` (else `speech`) chains; the picks' own figures are unchanged. Free stays platform-paid within its existing
   budgets (owner answer 9).
10. **The platform steps are charged at actual use (slice S7, owner decision 2026-12-13, two answers).**
    (a) _Charge actual use._ The clip re-hear speech, the caption correction, the per-clip research text call and the doubled
    OBSERVE sweep are charged to the user's wallet at the provider's reported cost, never above the job's approved maximum, through
    the same fixed-charge chokepoint as the picks and plan fees (key `hlx:<code>:<request id>`, idempotent, reserved before the
    call is sent, a failed or unusable call is free, the Free plan unchanged: the platform pays, the estimate quotes it nothing,
    the zero-clip refund returns these charges too). One call is charged at most its quoted maximum and a step's charges at
    most its estimate line, so the wallet can never be charged more than the quote showed. (b) _Estimate rate._ Each platform
    line is priced at the first model of its platform chain when that has an honest published price, else at the lead pick's
    rate (a safe fallback that never under-quotes): the estimate and the charge use the one function
    `highlightPlatformRatesOf`. Choices made in the build, for the owner to confirm: the sweep is charged only for the share the
    second pass added (370 of 740 sheets at 98.6 min), because the first pass is in the plan fee; a refused or spent sweep still
    runs and the platform pays that share (mandatory analysis is never stopped for an optional extra), where the three optional
    steps pause instead; a caption correction that parses but fails the acceptance checks is still charged (the call was
    usable and the cost real); a call whose own cost is unknown is not charged; translation, RESEARCH identify and brief, whole-video speech and SCAN stay the platform's.
    The worker gateway also gains the `CAPTION_CORRECTION` operation it was missing.

## Alternatives rejected

- **Pick the speech model in code or in an env var.** Rule 71 and rule 76 forbid it, and an admin has to change it the day a
  provider loses its credit.
- **Seed the two chains with defaults.** An older live-service refuses a policy version it does not know, so a seeded key would
  make a rollback impossible. Absent means file-service's own ranking, as before.
- **Send the user's output language as the hint.** It is the language of the written clips; sending it made the model
  translate Arabic speech.
- **Let the correction rewrite or add lines.** A model that may add lines can invent a caption. It may only fix or drop.
- **Translate a wrong-language line instead of dropping it.** That is exactly how the invented Arabic sentence was made.
- **A model call per candidate for the close look.** Each would be spend the user never approved (ADR-237 decision on the
  estimate). The close look is a local cut, free.
- **Re-hear in the worker with its own prompt and model.** The worker holds no platform secret and no prompt; the gateway
  decides.

## Consequences

- **Cost.** The platform and the user pay more for a deep job: up to 19 judge batches per pick instead of 8 (150 candidates, 8
  a call), two images a candidate for a seeing pick, twice the sweep sheets, one research call and one correction call per
  chosen clip, and about 6 to 9 re-hear pieces per 60 s clip. The estimate now says so; the figures are admin price data, not
  numbers in this document. Free videos are paid by the platform inside the daily budget. For a paid plan the four platform steps are now in the wallet charge at actual use (point 10), inside the approved maximum.
- **Deploy order.** file-service first, then chat-service, then live-service, in the same release is fine (the deployer
  enforces file-service first). file-service's request DTO is strict, so an older file-service answers 400 to `context` and
  `models`, and live-service would fail every speech piece. An older chat-service refuses a judge call of more than its image
  limit.
- **Rollback.** An older live-service refuses a policy version that carries `speech`, `speechClip`, `candidatesPerClip` or
  `maxCandidates`: roll the policy back to a version without them first.
- **Known limits.** The hints bias the model without guaranteeing a language. OpenAI's `prompt` can be echoed on silent audio
  (not mitigated; watch for the title in a transcript of silence). Research before speech is not built (decision 3). The
  correction and cue numbers are `// invariant` constants, not policy settings yet (rule 76 follow-up, named, not forgotten).
- **Not verified live.** Nothing here has run against a real provider or the production job. The acceptance runs are the
  three in the owner's answer 12.

## Testing

Unit and module specs cover each slice: file-service hints, DTO bounds and candidate order; the gateway hints and the clip
speech route; the caption order, the screen, the correction's reply checks and the cue cutter; the clip research unit and the
gateway operation; the shortlist rule and its bounds; the judge image ceiling; the estimate's platform lines. QA evidence
records follow each slice; the live proof is open.
