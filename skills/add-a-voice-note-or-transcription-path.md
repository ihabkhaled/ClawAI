# Skill — Transcribe audio, or add a provider that can

**When you need this**: audio is uploaded and something must read it, or a new
connector gains speech-to-text and should be usable for it.

**Related**: [`rules/17-rabbitmq-events-and-jobs.md`](../rules/17-rabbitmq-events-and-jobs.md) ·
[`rules/42-attachment-understanding.md`](../rules/42-attachment-understanding.md) ·
[`docs/04-backend/service-guide-file.md`](../docs/04-backend/service-guide-file.md)

---

## The shape of it

```
upload  →  magic-byte check  →  stored, extractedText = "[Audio file: x.mp3]"
        →  FILE_TRANSCRIBE_REQUESTED  (publishConfirmed)
        →  file-service's own queue, 3 retries then DLQ
        →  capable connector resolved
        →  PAYG reserve (surface TRANSCRIPTION, charged to the uploader)
        →  provider call  →  finalize on MEASURED units  (or release)
        →  saveExtractionResult(transcript)  →  FILE_TRANSCRIBE_COMPLETED
```

The work stays **inside file-service** on purpose. `extractedText` is written by
exactly one method, `FilesRepository.saveExtractionResult`, and there is no
endpoint that writes it from outside. Keeping the transcription there means one
writer, not two, and follows the OCR fallback that was already there.

The queue is still real: the job goes through RabbitMQ, so it retries, dead-letters
and runs concurrently with the service's prefetch, rather than blocking the upload.

## Adding a provider

1. Write an adapter in `apps/claw-file-service/src/modules/files/adapters/`, a
   plain exported function `(baseUrl, apiKey, base64, mimeType, model,
maxOutputTokens?)` → `TranscriptionProviderResult` (`{ text, usage?,
durationSeconds? }`). Return whatever the provider MEASURES — token usage or
   clip duration — because that is what PAYG settles on. A token-bounded API
   must send `maxOutputTokens` (the hold's granted ceiling). Match the existing
   two.
2. **Price it** before it can be called: a `ModelCostVersion` seed row in
   routing-service — `audioPerUnitMicroUsd` (per second) if the provider bills
   per minute, token rates if it bills per token — and a seed version bump
   (skill [`meter-a-paid-provider-call.md`](meter-a-paid-provider-call.md),
   "Meter a per-unit surface"). A per-second provider also goes in
   `TRANSCRIPTION_PAYG_PER_SECOND_PROVIDERS`. An unpriced model is refused as
   `CREDIT_CHECK_UNAVAILABLE`, never transcribed for free.
3. Add the provider to `TRANSCRIPTION_PROVIDER_PRIORITY`. Order is preference,
   first capable wins.
4. Make sure the connector's adapter reports `supportsAudio` correctly in
   **connector-service** — that flag is what the capability client filters on.
   OpenAI's said `false` while routing already listed it as an audio provider;
   the two sources of truth disagreed and the fallback was unreachable.
   **Do not hardcode `true` for every model a provider's `/models` list
   returns** — that is the exact bug fixed below. If the provider's list
   endpoint carries no real per-model modality data (most don't), write a
   name-pattern heuristic in that adapter's own `constants/` file
   (`gemini-audio-heuristics.constants.ts` is the template) that fails
   closed: unknown/preview/experimental model names default to
   `supportsAudio: false`, never `true`.

## The rules that do not bend

- **No capable connector is a refusal, not a silent pass.** If nothing can
  transcribe, `FILE_TRANSCRIBE_FAILED` is published and `extractionError`
  explains why. Never invent a transcript and never leave the user guessing.
- **A failed transcription does not downgrade the row.** The file already
  reached `COMPLETED` with usable metadata at upload; flipping it to `FAILED`
  because an optional enrichment failed loses the attachment entirely.
- **The job is published with `publishConfirmed`, not `publish`.** A dropped
  transcription job is silent — the file just never gains text.
- **Subscribe in `onModuleInit`.** The topic exchange discards a routing key
  with no bound queue, and queues are asserted by the consumer. Publishing
  before the consumer has ever run loses the message with no DLQ entry.
- **`content` is the audio, `extractedText` is the transcript.** Same rule as
  every other attachment ([ADR-095](../docs/13-adr/adr-095-attachment-text-extraction-pipeline.md)):
  handing base64 audio to a text model is how "I can't read the attached file"
  happened the first time.

## Metering — every paid transcription holds credit first (multimodal batch 4)

Transcription is a PAYG surface, `PaygSurface.TRANSCRIPTION`
(`TranscriptionMeterManager`, same shape as image-service's
`callMeteredCloudProvider`). Per provider ATTEMPT:

1. **Reserve**, charged to the job's `userId` (the uploader), `requestId`
   `transcription:${fileId}:${provider}` — stable across a redelivery, distinct
   per provider, so a modality fall-through is a second, separate hold.
   - OpenAI `whisper-1` (per second): `audioSeconds` = worst case from bytes at
     a 1,000 B/s floor (bounded 1..7,200), `requestedMaxOutputTokens` 1.
   - Gemini (per token): `promptTokens` = 32 tokens/s + 128 instruction,
     output = 8 tokens/s + 1,024 headroom (thinking counts inside it).
2. **Call** the provider with `hold.maxOutputTokens` (Gemini only — whisper has
   no such parameter).
3. **Finalize on measured units**: whisper's `verbose_json` `duration` rounded
   up; Gemini's `usageMetadata`. Missing measurement → the reserved figure,
   never zero.
4. **Release** on a throw, a timeout (`TIMEOUT`) or an empty transcript.

Refusals are RESULTS, not throws, and they stop the candidate loop — no
fall-through to a second paid provider:

| Cause                                                                | `reasonCode` on `file.transcribe_failed`                    |
| -------------------------------------------------------------------- | ----------------------------------------------------------- |
| 402 (balance), or a clamped hold (released, `CANCELLED`)             | `INSUFFICIENT_CREDIT`                                       |
| Meter unreachable, `PAYG_PRICING_UNAVAILABLE`, `PAYG_MODEL_UNPRICED` | `CREDIT_CHECK_UNAVAILABLE` (fails closed, no provider call) |

An exempt provider / admin / kill switch comes back `metered: false` — the call
runs and finalize/release are no-ops. Do not special-case it. The "already has a
transcript" skip runs BEFORE the reserve, so a redelivered job takes no hold.
Logs carry reservation id, surface and outcome — never a balance (rule 37 item 4).

**Deploy order**: auth-service must know `PaygSurface.TRANSCRIPTION` (rebuilt
`@claw/shared-types`) and routing must have run seed v5 (whisper-1 price)
before file-service ships, or every paid transcription fails closed as
`CREDIT_CHECK_UNAVAILABLE`.

## The recorder, and why a control is dimmed

`VoiceVideoRecorder` sits in the composer — once, in `OrchestrationPageShell`
and in chat's toolbar, so all nine lab pages, Compare, and chat get it
together. It hands the recorded `File` to the composer's `ingestFiles`, which
is the same upload pipeline the paperclip uses: antivirus, magic bytes, chunked
transport above the threshold. There is no second upload path and there must
not be one.

While recording, `VoiceVideoRecorder` renders `RecordingSurface`
(`components/chat/recording-surface.tsx`) instead of the old inline bar: a
full-screen sheet with a live camera preview (video notes) or a large
`RecordingWaveform` (voice notes), an elapsed timer, and a rounded pill bar —
cancel (X), a compact live waveform, stop (square), send (arrow). The waveform
is driven by `useRecordingWaveform`, an `AnalyserNode` on the SAME
`MediaStream` `useMediaRecorder` is already capturing (now exposed as
`stream`/`activeKind` on its return value) — never a second `getUserMedia`
call. Stop and Send both call the recorder's `stop()`; Send is the immediate-
intent affordance the reference UI calls for, but nothing here auto-submits
the chat message itself — that remains the composer's own Send button, same as
every other attachment. A browser with no `AnalyserNode` just shows flat bars;
recording, upload, and the timer are unaffected.

**The label comes from the file name.** A stored video reads "Video note" only when the recorder named it
(`video-note-<stamp>.<ext>`, `buildRecordingFilename`); a link download or an uploaded file reads "Video"
(`getVideoLabelKey`, used by the message attachment and the file library). Rename the stem only together with that
function: clips already stored keep the old name.

## Reliable upload — chunked transport for anything above 4MB

`useComposerAttachments` no longer POSTs the whole file as one JSON body. It
calls `useChunkedUpload`, which:

- sends a file at or below `CHUNKED_UPLOAD_THRESHOLD_BYTES` (4MB) through the
  original single-shot `/files/upload`;
- above that, splits it into `CHUNKED_UPLOAD_CHUNK_BYTES` (2MB) pieces and
  calls the four endpoints file-service added under `/files/upload/chunked/`:
  `init` → `chunks/:index` (repeated) → `complete`, with `status` for resuming;
- retries a failed chunk with capped exponential backoff
  (`CHUNKED_UPLOAD_MAX_RETRIES_PER_CHUNK` = 4 attempts, never unbounded — see
  "No Infinite Polling"), and if the whole session still fails, a second
  `upload()` call for the SAME `File` resumes via `getChunkedUploadStatus`
  instead of re-sending chunks the server already has;
- reports `percent`/`bytesPerSecond`/`etaSeconds`/`elapsedSeconds` at least
  once a second (`UploadProgressSnapshot`, rendered by the shared
  `UploadProgressIndicator` — main chat composer and every
  `OrchestrationPageShell` lab both use it, not a copy each).

Server-side, `ChunkedUploadManager`
(`apps/claw-file-service/.../managers/chunked-upload.manager.ts`) holds each
session as a manifest + per-chunk file under
`<FILE_STORAGE_PATH>/.chunk-sessions/<uploadId>/` — deliberately NOT a new
Prisma model, since a chunked-upload session is transient (minutes) and this
change had no live DB connection to prove a migration safe against. `complete`
is the ONLY place that concatenates the chunks and runs `FileSecurityManager`
(magic bytes, zip-bomb, ClamAV) against the WHOLE reassembled buffer — a
payload split across chunk boundaries is scanned whole, never bypassable
per-chunk. `FilesService.uploadFile` and `completeChunkedUpload` now share one
`persistUploadedFile` tail so both paths run the identical pipeline.

Three decisions that will look arbitrary later:

- **The recorder does NOT ask the selected chat model (batch 10b).** Every chat
  model takes a voice note (audio is transcribed out of band, the transcript is
  framed as speech) and every model takes a video (native on video-capable
  Gemini, else frames + transcript). So `useModelMediaCapabilities()` takes no
  arguments and serves chat, the nine labs and both Compare surfaces
  (`useCompareMediaCapabilities` was deleted):
  - mic: enabled while ANY `available-models` row has `supportsAudio` (or the
    list is empty / unavailable); dimmed reason `mediaUi.recorder.noTranscription`;
  - camera: enabled unless the plan's `maxVideoSeconds === 0` (read from the
    existing `useEntitlements` query, never a second fetch); dimmed reason
    `mediaUi.recorder.videoDisabledByPlan`. `supportsVision` plays no part.
    The rule lives in `utilities/media-capabilities.utility.ts#resolveMediaCapabilities`.
- **A blocked control is DIMMED, not hidden.** Hiding a control teaches
  nothing; a dimmed one with a reason in its `title`/`aria-label` says why.
- **Unknown means ENABLED.** An empty catalog, a row without the flag, or
  entitlements still loading all leave the button live; a clear server error
  beats a control that is greyed out and unexplained.
- **The catalog's video flag is `supportsVideoInput`** (connector-service,
  batch 7). It drives the model-picker "Video" badge, not the recorder.

**The recording length is capped** (`MEDIA_RECORDING_MAX_MS`, 5 minutes) — in
the browser only. The real limits, in order:

| Limit                   | Where                                        | What it bounds                                                                 |
| ----------------------- | -------------------------------------------- | ------------------------------------------------------------------------------ |
| 5-minute recorder cap   | frontend `MEDIA_RECORDING_MAX_MS`            | the voice-note button only; an uploaded file bypasses it                       |
| 12 MB transcription cap | file-service `MAX_TRANSCRIBABLE_AUDIO_BYTES` | refused as `AUDIO_TOO_LARGE` before any provider or meter call                 |
| 50 MB upload cap        | file-service `MAX_FILE_SIZE`                 | storage, not cost                                                              |
| PAYG hold               | `TranscriptionMeterManager`                  | the uploader's credit must cover the worst-case clip, or `INSUFFICIENT_CREDIT` |

**Every exit path releases the tracks.** Stop, cancel, hitting the cap, a
recorder error, a failed constructor, unmount, and unmount while the permission
prompt is still open. A leaked microphone or camera is the worst outcome this
feature can produce, and it is the one a test will not notice unless it asserts
on the tracks.

## A video's audio track uses this same path (multimodal batch 7)

file-service's `VideoProcessingManager` extracts a video's first audio track
with ffmpeg (16 kHz mono MP3) and hands it to
`TranscriptionManager.transcribeDerivedAudio` — the same candidate loop and
PAYG meter, charged to the uploader, under its own request id
(`transcription:${fileId}:video-audio:${provider}`) and held on the MEASURED
seconds from ffprobe. It never writes the row; the video job owns that single
write. A change to the candidate loop, the meter or an adapter reaches videos
too — run `video-processing.manager.spec.ts` and the derived-audio block of
`transcription-metering.spec.ts`. Runbook:
[`debug-a-video-the-model-cannot-read.md`](./debug-a-video-the-model-cannot-read.md).

## What is NOT solved yet

- **Duration is bounded by bytes and credit, not measured before the call.**
  An uploaded (not recorded) file skips the 5-minute recorder cap; the 12 MB
  transcription cap and the PAYG hold are what bound it. The hold sizes the
  clip from bytes at a 1,000 B/s floor, so it over-holds low-bitrate audio for
  the seconds the call runs — the finalize gives the difference back.
- **A redelivered job reuses its `requestId`.** The job never throws (failures
  are recorded on the row), so redelivery only happens on a crash mid-attempt.
  auth reuses a hold only while it is still OPEN (`findOpenPaygReservation`);
  after a release or finalize the same id takes a fresh hold. An orphaned open
  hold from the crash is reclaimed by the sweeper after `PAYG_RESERVATION_TTL_MS`.
- **Modality naming disagrees.** connector-service emits the modality string
  `'AUDIO'`; routing-service's `ModalityKind` uses `'AUDIO_INPUT'`. The
  capability client matches what is actually emitted. Reconciling them is a
  routing-owned change.
- **Gemini's `supportsAudio` is still a name-pattern heuristic, not a synced
  fact.** See "Solved: a Gemini model marked audio-capable that Gemini itself
  refuses" below — neither of Gemini's own list endpoints reports per-model
  audio-input support, so `isGeminiAudioCapableModel` guesses from the model
  ID and fails closed for anything outside the numbered stable
  `gemini-<N>-{flash,pro}` family. A real audio-capable model that ships under
  an unfamiliar name (a new family, not `flash`/`pro`) will read as
  NOT audio-capable until the pattern is widened by hand. The fallback below
  softens the blast radius of getting this wrong, but does not remove the
  need for a human to confirm and widen the allowlist when Google ships a new
  audio-capable line.

## Solved: a voice note reaching the model as nothing (2026-09-23)

The live bug: a user sent a voice note to Gemini and the model answered from
prior chat context as though nothing was attached. Root cause was two bugs
stacked, both in the read path, not the write path:

1. **The race chat-service's own bounded wait was built to prevent, hiding
   inside a status check that couldn't see it.** An audio row reaches
   `FileIngestionStatus.COMPLETED` the instant the upload lands —
   `TranscriptionManager` writes the `[Audio file: x.mp3]` placeholder there
   on purpose (see "The shape of it" above), because the row is a coherent,
   downloadable attachment before a single word is transcribed. But
   `FilesService#getIngestionState` — the endpoint
   `ContextAssemblyManager#waitForIngestion` polls before assembling a turn —
   reported that persisted `COMPLETED` verbatim. Chat-service's wait loop only
   waits while the state is `PENDING`/`PROCESSING`, so it never waited at all:
   it saw `COMPLETED` on the very first poll and moved on, seconds or minutes
   before the real transcription job (dispatched over
   `FILE_TRANSCRIBE_REQUESTED`) had even started.
2. **The placeholder then reached the model as if it were the transcript.**
   `ContextAssemblyManager#decodeFileContent` had no audio-specific branch. An
   audio file's `extractedText` was non-empty and the file wasn't an image, so
   it fell into the generic "hand back the extracted text" branch — and handed
   the model the literal string `[Audio file: memo.mp3]`, framed as
   `ATTACHED FILE "memo.mp3" (use this to answer the user's questions): [Audio
file: memo.mp3]`. A model reading that sees nothing it can act on and,
   reasonably, answers as though no attachment exists — exactly the report.

Fixed both ends, without changing what the persisted `ingestionStatus` column
means anywhere else it's read:

- `FilesService#effectiveIngestionStatus` (in `files.service.ts`) is consulted
  by `getIngestionState` only. For an audio file whose `extractedText` still
  starts with `AUDIO_PLACEHOLDER_PREFIX`, it reports `PROCESSING` (or `FAILED`,
  if `extractionError` is already set) instead of the raw `COMPLETED` —
  routing a voice note into the same bounded wait every other async-extracted
  format already gets, at zero cost to what `COMPLETED` means to
  `getFileContent`, the file list, or anywhere else the real column is read.
  chat-service keeps its own copy of the same literal
  (`AUDIO_TRANSCRIPTION_PLACEHOLDER_PREFIX` in `voice-note.constants.ts`)
  rather than importing it from `@claw/shared-constants`: touching that shared
  package marks every service "affected" for the pre-commit
  gate, which then needs a generated Prisma client for services this change
  has nothing to do with — not worth it for a one-line string. Each copy is
  pinned by a test on its own side, so a future rename on one breaks a test
  instead of silently drifting.
- `ContextAssemblyManager#decodeAudioContent` (called from `decodeFileContent`
  before the generic extracted-text branch) now tells three states apart: a
  finished transcript is wrapped in `VOICE_NOTE_TRANSCRIPT_FRAME`
  (`voice-note.constants.ts`) — "The user sent this as a voice note, not typed
  text… answer as if you heard them say it" — so the model treats it as
  spoken words, not a pasted document; a transcription failure states the
  recorded reason; and a row still carrying the placeholder after the bounded
  wait says plainly that the voice note is still being transcribed, the same
  honest-degradation pattern already used for a still-extracting PDF.

**The stated tradeoff**: the bounded wait re-uses `FILE_INGESTION_WAIT_TIMEOUT_MS`
(12s) rather than a longer, audio-specific timeout. A short voice note
transcribes well inside that window; a long one (transcription itself is
allowed up to `TRANSCRIPTION_PROVIDER_TIMEOUT_MS`, 120s, on the file-service
side) may still be "still being transcribed" when the turn is assembled, and
the user has to send the message again a moment later — the same UX already
accepted for a slow-to-parse PDF, rather than making every message with an
attachment wait longer on the common case to cover the rare long recording.

Tests: `apps/claw-file-service/src/modules/files/services/__tests__/files.service-extraction.spec.ts`
(`getIngestionState` → `an audio row still carrying the transcription placeholder`)
and `apps/claw-chat-service/src/modules/chat-messages/managers/__tests__/context-assembly-attachments.spec.ts`
(`voice notes`).

## Solved: a Gemini model marked audio-capable that Gemini itself refuses (2026-09-24)

The live bug: every automatic transcription through Gemini failed with 400
`"Audio input modality is not enabled for models/antigravity-preview-05-2026"`.
`TRANSCRIPTION_PROVIDER_PRIORITY` always picked GEMINI first, and the
connector catalog's first audio-capable GEMINI row was always this one model.

Root cause was `GeminiAdapter#syncModels`
(`apps/claw-connector-service/.../managers/adapters/gemini.adapter.ts`)
hardcoding `supportsAudio: true` for **every** model the sync read — not a
stale or wrong hand-curated row for this one model, a blanket default for the
whole provider. It looked like a live sync but wasn't one: Gemini's
OpenAI-compatible `/models` list carries only `id`/`object`/`created`/
`owned_by` (see `GeminiModelEntry`), and Google's native `/v1beta/models`
list (already fetched for context windows) reports no audio-input boolean
either. There was never a real signal to sync `supportsAudio` from, so
every future preview/experimental Gemini model, or a whole new non-`gemini`
product line, would have gotten the same wrong `true`.

Fixed at the mechanism, not the one model:

- `isGeminiAudioCapableModel` (new:
  `apps/claw-connector-service/src/modules/connectors/constants/gemini-audio-heuristics.constants.ts`)
  replaces the hardcoded `true`. It fails closed: only the canonical
  `gemini-<major>[.<minor>]-{flash,pro}[-lite][-<digits>]` family reads as
  audio-capable; anything containing `preview`/`exp`/`experimental`/
  `thinking`/`live`, or any non-`gemini` product line, reads `false`. No
  regex — a hand-rolled segment/digit walk, same reasoning as
  `MODEL_VERSION_DIGITS` in the frontend's `model-recency.constants.ts`: a
  security linter cannot prove a `\d+` group is safe from catastrophic
  backtracking, splitting and checking digits can.
- `TranscriptionCapabilityClient` gained `findCapableModels()` (plural),
  returning one candidate per provider in `TRANSCRIPTION_PROVIDER_PRIORITY`
  order instead of stopping at the first match. `findCapableModel()`
  (singular) still exists — `findCapableModels().at(0) ?? null` — for any
  caller that only wants one answer.
- `TranscriptionManager` walks that whole candidate list. On a genuine
  `"...modality is not enabled..."` refusal from the provider
  (`isAudioModalityRejection` in the new
  `apps/claw-file-service/src/modules/files/utilities/transcription-error.utility.ts`,
  which reaches into `error.response.data` the same way
  claw-image-service's `extractProviderErrorMessage` does — that pattern is
  reused verbatim, not reinvented), it falls through to the next candidate
  instead of failing the whole job. Every OTHER failure (rate limit, auth,
  empty transcript, a genuinely bad recording) still stops at the first
  candidate and is recorded as a real failure — falling through on those
  would mean paying a second provider for a request that was never going to
  succeed. **Superseded 2026-09-25 for 429s and for the one-per-provider
  list** — see the next section.

**The stated tradeoff**: the heuristic can be wrong in the other direction —
a real audio-capable Gemini model that does not match the stable
`flash`/`pro` pattern reads as not-capable until a human confirms it and
widens `GEMINI_AUDIO_FAMILY_NAMES`/`GEMINI_AUDIO_UNSAFE_MARKERS`. That is the
deliberate side of failing closed: a wrong "not capable" is a clean
`NO_CAPABLE_CONNECTOR` refusal the user can read; a wrong "capable" is a
malformed request behind a provider's back, dressed up as a bug in the
user's recording.

Tests: `apps/claw-connector-service/src/modules/connectors/constants/__tests__/gemini-audio-heuristics.constants.spec.ts`,
the new case in `apps/claw-connector-service/src/modules/connectors/__tests__/gemini-context-window.spec.ts`,
`apps/claw-file-service/src/modules/files/utilities/__tests__/transcription-error.utility.spec.ts`,
the `findCapableModels` cases in `transcription-capability.client.spec.ts`,
and the `provider fallback on an audio-modality rejection` describe block in
`transcription.manager.spec.ts`.

## Solved: the 09-24 fix never reached prod's catalog, and a 429 ended the job (2026-09-25)

The live bug, one day after the section above shipped: every voice note still
went to `models/antigravity-preview-05-2026` (400), fell through to OpenAI
`whisper-1` (429, the key had no quota), and the user was told "Audio
transcription failed: Request failed with status code 429" — relayed by the
model, since chat-service hands `extractionError` to it verbatim.

Three separate causes:

1. **The heuristic was deployed but never applied.** connector-service has no
   scheduled sync; rows keep whatever the last admin-triggered sync wrote.
   Prod's last GEMINI sync was 2026-09-22, so all 63 GEMINI rows — imagen,
   veo, lyria, embeddings — still said `supports_audio = true`. Fix:
   `snapshotSupportsAudio` / `snapshotSupportsVideoInput`
   (connector `utilities/snapshot-media-capability.utility.ts`) re-apply the
   Gemini heuristics when the models snapshot is built. They only narrow.
2. **One candidate per provider, chosen by alphabet.** The snapshot is sorted
   by key and `antigravity` sorts first. Fix: `selectTranscriptionCandidates`
   (file-service `utilities/transcription-candidates.utility.ts`) — up to
   `TRANSCRIPTION_MAX_CANDIDATES_PER_PROVIDER` (2) models per provider,
   `flash-lite` → `flash` → other, EXPOSED before unexposed, and
   `TRANSCRIPTION_UNSTABLE_MODEL_MARKERS` rows only when nothing stable exists.
   OpenAI is offered once (its model is always `whisper-1`).
3. **A 429 was terminal.** A 429 means the provider processed nothing, so
   moving on is free. `classifyTranscriptionFailure` sorts every failure into
   `MODEL_REJECTED` (modality 400, 404 → next model, same provider first),
   `RATE_LIMITED` (one `TRANSCRIPTION_RATE_LIMIT_BACKOFF_MS` retry per JOB,
   then the provider is skipped), `QUOTA_EXHAUSTED` (OpenAI
   `insufficient_quota` → provider skipped, no retry) and `TERMINAL` (stop).
   `TRANSCRIPTION_MAX_PROVIDER_CALLS` (4) bounds the job; each call is its own
   PAYG hold (`transcription:<file>:GEMINI`, `…:GEMINI:2`), released on
   failure.

And the user now reads a fixed sentence (`TRANSCRIPTION_PROVIDER_BUSY_MESSAGE`,
`…_UNAVAILABLE_MESSAGE`, `…_NO_USABLE_MODEL_MESSAGE`,
`…_PROVIDER_FAILED_MESSAGE`); the raw provider text stays in the log.

**Deliberately not done:** no new `FileTranscribeFailureReasonCode`. The event
has no consumer, and editing `@claw/shared-types` marks every service
affected. The event still says `PROVIDER_ERROR`; the `kind=` in the log and
the sentence in `reason` carry the detail. No frontend string either — no UI
renders `extractionError` for audio; the model relays it in the user's own
language.

Runbook: [`docs/11-runbooks/runbook-voice-note-transcription-failed.md`](../docs/11-runbooks/runbook-voice-note-transcription-failed.md).

## Solved: Gemini answered 200 with 0 characters, and one empty answer ended the job (2026-09-25)

Measured live: Gemini 2.5 Flash spent 1002 completion tokens on a clip another
run did in 453 (thinking), and once returned HTTP 200 with
`received 0 characters — prompt=207 completion=158`. An empty transcript was
`TERMINAL`, so the video's `audioStatus` went `TRANSCRIPTION_FAILED` on the
first try.

1. **Thinking off, temperature 0.** `buildGeminiGenerationConfig`
   (`utilities/gemini-transcription-response.utility.ts`) puts
   `temperature: 0`, the granted `maxOutputTokens` and — only for
   `GEMINI_THINKING_OFF_MODEL_PREFIXES` (`gemini-2.5-flash-lite*`; check a
   provider's model reroutes before adding a prefix, 2.5 Flash left this list
   when Google began serving it with a model that rejects 0) —
   `thinkingConfig: { thinkingBudget: 0 }` in ONE
   `generationConfig`. 2.5 Pro 400s on 0; 2.0 / 3.x / unknown models get no
   thinking field. Adding a model family = one prefix in that constant, plus a
   case in `gemini-transcription-response.utility.spec.ts`.
2. **Read the response part by part.** Only non-`thought` parts are
   transcript. `finishReason` and `promptFeedback.blockReason` are read and
   logged with token counts (never the text). A block
   (`GEMINI_BLOCKED_FINISH_REASONS`) → `TranscriptionResponseError`
   `BLOCKED` → `TERMINAL`, user reads `TRANSCRIPTION_CONTENT_BLOCKED_MESSAGE`.
   `MAX_TOKENS` → `TRUNCATED` → `INCOMPLETE_RESPONSE`: next model, no
   same-model retry (same ceiling, same cut). Reasoning-only → `THOUGHT_ONLY`
   → treated as empty.
3. **One retry on an empty answer.** `EMPTY_RESPONSE` gets ONE same-model
   retry per JOB (`walk.emptyRetryUsed`, like `backoffUsed`, no delay). The
   retry is the next `providerAttempt`, so its request id is `…:GEMINI:2` —
   the existing per-call suffix, not a new scheme — and a fresh hold; the
   empty one was already released in `attemptCandidate`'s catch. Then the
   walk moves to the next candidate (provider NOT blocked). All inside
   `TRANSCRIPTION_MAX_PROVIDER_CALLS`. A credit refusal on the retry still
   ends the walk (rule 37 item 18).

Classification lives in ONE place: `classifyTranscriptionFailure` reads the
typed `issue`, never the message. A plain `Error` with the empty-transcript
text stays `TERMINAL` — only the typed error retries.

**Deliberately not done — silence detection for video.** `volumedetect` is
cheap, but the honest outcome needs a new `VideoAudioStatus` in
`@claw/shared-types` (every service affected), and reusing `TRANSCRIBED`
with no provider would mislead the UI and the model. A silent track still ends
`TRANSCRIPTION_FAILED` after two released holds.

Tests: `gemini-transcription.adapter.spec.ts` (config per model, parts,
finish reasons), `gemini-transcription-response.utility.spec.ts`,
`transcription-error.utility.spec.ts`, the "a 200 that is not a transcript"
block of `transcription.manager.spec.ts`, and the empty / credit-refusal
cases of `transcription-metering.spec.ts`.

## Speech OUT: read aloud is a background job, not a request (2026-09-25)

Transcription is speech in; "Read aloud" is speech out and lives in
chat-service, but the two are benchmarked together
(`scripts/qa-lab/media-latency-bench.mjs`) and fail in the same way when forced
through one synchronous request. Measured: Gemini TTS renders ~36 chars/s, so
any reply over ~1,200 characters died at nginx's 60 s.

When you touch read aloud:

1. **Never make a speech request wait on a provider.** `POST
/chat-messages/:id/speech` answers 200 READY / 202 GENERATING;
   `SpeechJobManager` does the work; `GET` is the poll.
2. **Segment, then meter per segment.** `segmentSpeakableText` (first ≤ 160,
   rest ≤ 600, sentence → clause → space). One hold per attempt per segment,
   requestId `tts:<msg>:<hash>:g<gen>:seg<n>:<attempt>`; store before finalize;
   release on a failed store; a credit refusal stops every segment.
3. **One job per reply across replicas** via `SpeechJobLockStore` (Redis
   `SET NX PX`). Do not replace it with an in-process map — prod runs 4 replicas.
4. **Bounded everything.** Job deadline 3 min; per-attempt timeout 12 s + 60
   ms/char (≤ 40 s), one timeout retry per segment; the player polls every 700 ms
   for at most 258 polls and only from the mounted player.
5. **Prove it** with `node scripts/qa-lab/media-latency-bench.mjs` (it now
   records `postMs`, `firstAudioMs` and time-to-READY per size) and
   `qa/test-multimodal.sh` (polls to READY, replay must be HTTP 200 with no new
   `TTS` CONSUMPTION row).

## Verify

```bash
cd apps/claw-connector-service
npx vitest run src/modules/connectors/constants/__tests__/gemini-audio-heuristics.constants.spec.ts \
  src/modules/connectors/__tests__/gemini-context-window.spec.ts \
  src/modules/connectors/managers/__tests__/models-snapshot.manager.spec.ts

cd ../claw-file-service
npx vitest run src/modules/files/managers/__tests__/transcription.manager.spec.ts \
  src/modules/files/clients/__tests__/transcription-capability.client.spec.ts \
  src/modules/files/utilities/__tests__/transcription-error.utility.spec.ts \
  src/modules/files/utilities/__tests__/transcription-candidates.utility.spec.ts \
  src/modules/files/managers/__tests__/transcription-metering.spec.ts \
  src/modules/files/managers/__tests__/chunked-upload.manager.spec.ts

cd ../claw-frontend
npx vitest run src/hooks/files/__tests__/use-chunked-upload.test.ts \
  src/hooks/files/__tests__/use-recording-waveform.test.ts \
  src/utilities/__tests__/chunked-upload.utility.test.ts \
  src/utilities/__tests__/recording-waveform.utility.test.ts \
  src/components/chat/__tests__/voice-video-recorder.test.tsx
```

Live, per [`rules/49`](../rules/49-qa-team-discipline-and-test-evidence.md):
upload a real voice recording with a Gemini key configured, and confirm from
the file-service log that `FILE_TRANSCRIBE_COMPLETED` carries a character count
that matches what was said. A transcript nobody read is not evidence.
