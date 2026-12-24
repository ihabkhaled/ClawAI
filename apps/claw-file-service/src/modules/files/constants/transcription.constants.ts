import { getConnectorPreset } from '@claw/shared-utilities';

// B6b — audio transcription constants.
//
// Declaration ownership (rules/12): nothing in here may be declared inline in a
// manager, client or adapter.

/**
 * Which connector provider gets asked first when more than one has an
 * audio-capable model configured.
 *
 * Order is quality-then-cost, not alphabetical: Gemini's native
 * `generateContent` accepts the audio inline and returns a transcript in one
 * hop, while OpenAI needs a separate Whisper deployment. A provider absent from
 * this list is ignored even if its snapshot row claims audio support — we ship
 * an adapter for exactly these two, and guessing at a third is how a "capable"
 * routing decision turns into a 404 the user reads as "transcription is broken".
 */
export const TRANSCRIPTION_PROVIDER_GEMINI = 'GEMINI';
export const TRANSCRIPTION_PROVIDER_GROQ = 'GROQ';
export const TRANSCRIPTION_PROVIDER_OPENAI = 'OPENAI';
export const TRANSCRIPTION_PROVIDER_PRIORITY: readonly string[] = [
  TRANSCRIPTION_PROVIDER_GEMINI,
  TRANSCRIPTION_PROVIDER_GROQ,
  TRANSCRIPTION_PROVIDER_OPENAI,
];

/**
 * The one transcription model each provider is asked for, whatever its catalogue rows say: the
 * transcribers of Gemini and Groq are not chat rows, and the connector sync drops or refuses them.
 * A provider row only proves the connector is configured.
 */
export const GEMINI_DEDICATED_TRANSCRIPTION_MODEL = 'gemini-transcribe-1';
export const GROQ_TRANSCRIPTION_MODEL = 'whisper-large-v3-turbo';
export const TRANSCRIPTION_DEDICATED_MODELS: ReadonlyMap<string, string> = new Map([
  [TRANSCRIPTION_PROVIDER_GEMINI, GEMINI_DEDICATED_TRANSCRIPTION_MODEL],
  [TRANSCRIPTION_PROVIDER_GROQ, GROQ_TRANSCRIPTION_MODEL],
  [TRANSCRIPTION_PROVIDER_OPENAI, 'gpt-transcribe'],
]);

/** Providers whose catalogue rows may also be walked as extra models after the dedicated ones. */
export const TRANSCRIPTION_EXTRA_ROW_PROVIDERS: readonly string[] = [TRANSCRIPTION_PROVIDER_GEMINI];

/**
 * Models that return a start and end for every word. Only these may serve a request that needs word
 * times (Highlights captions): a model not listed is never asked, so no caption rests on guessed times.
 */
export const TRANSCRIPTION_WORD_TIME_MODELS: readonly string[] = [
  GEMINI_DEDICATED_TRANSCRIPTION_MODEL,
  GROQ_TRANSCRIPTION_MODEL,
];

/** Providers whose model gives no times of any kind: a timed request skips them. */
export const TRANSCRIPTION_UNTIMED_PROVIDERS: readonly string[] = [TRANSCRIPTION_PROVIDER_OPENAI];

/** `file.stt.providerOrder` values: the dedicated transcribers, first to last. */
export const TRANSCRIPTION_ORDER_DEFAULT = 'gemini-groq-openai';
export const TRANSCRIPTION_ORDER_OPTIONS: readonly string[] = [
  'gemini-groq-openai',
  'gemini-openai-groq',
  'groq-gemini-openai',
  'groq-openai-gemini',
  'openai-gemini-groq',
  'openai-groq-gemini',
];

export const GROQ_TRANSCRIPTION_DEFAULT_BASE_URL = getConnectorPreset('GROQ')?.defaultBaseUrl ?? '';

/** Gemini's Interactions API, the route `gemini-transcribe-1` is served on, under the native base URL. */
export const GEMINI_INTERACTIONS_PATH = '/interactions';
export const GEMINI_TRANSCRIBE_MODE_VERBATIM = 'verbatim';
export const GEMINI_TRANSCRIBE_GRANULARITY_WORD = 'word';
export const GEMINI_TRANSCRIBE_AUDIO_INPUT_TYPE = 'audio';
export const GEMINI_TRANSCRIBE_WORD_INFO_TYPE = 'word_info';
export const GEMINI_TRANSCRIBE_TEXT_CONTENT_TYPE = 'text';

/** The multipart field that asks Groq for word and segment times. */
export const SPEECH_TIMESTAMP_GRANULARITY_FIELD = 'timestamp_granularities[]';
export const SPEECH_GRANULARITY_WORD = 'word';
export const SPEECH_GRANULARITY_SEGMENT = 'segment';

/** Words are grouped into the timed segments a video transcript carries. */
// invariant(unit): a grouping rule for a derived view of word times, not a tunable limit.
export const TRANSCRIPT_SEGMENT_GAP_MS = 800;
// invariant(unit): keeps a line readable when a speaker never pauses or ends a sentence.
export const TRANSCRIPT_SEGMENT_MAX_WORDS = 30;
export const TRANSCRIPT_SENTENCE_END_PATTERN = /[.!?\u061F\u06D4\u3002\u0964]$/u;

/**
 * The free local speech container (ADR-128). Not a connector row: it never
 * appears in the models snapshot, so the capability client appends it AFTER
 * every cloud candidate. Its model is fixed like OpenAI's whisper-1 — the same
 * `Systran/faster-whisper-small` the compose `speech` service pre-pulls, so the
 * two must change together. Multilingual on purpose (`.en` variants are not).
 */
export const LOCAL_TRANSCRIPTION_PROVIDER = 'LOCAL';
export const LOCAL_TRANSCRIPTION_MODEL = 'Systran/faster-whisper-small';
/** speaches ignores auth; the OpenAI adapter still sends a bearer, so send an inert one. */
export const LOCAL_TRANSCRIPTION_API_KEY = 'local';
/** The OpenAI-compatible API root under the container's base URL. */
export const LOCAL_SPEECH_API_PATH = '/v1';
export const LOCAL_SPEECH_HEALTH_PATH = '/health';
export const LOCAL_SPEECH_PROBE_TIMEOUT_MS = 2_000;

/** The modality string connector-service puts in `modalitiesIn` for audio. */
export const TRANSCRIPTION_AUDIO_MODALITY = 'AUDIO';

/**
 * OpenAI's snapshot rows are CHAT models; none of them is the transcription
 * deployment. The capability lookup proves OpenAI is configured and reachable,
 * these constants name the endpoint's actual model.
 *
 * OpenAI is asked for `gpt-transcribe` only. whisper-1 and the gpt-4o transcribers close
 * 2027-02-26 and are no longer called. gpt-transcribe documents no word or segment times, so
 * OpenAI never serves a request that needs times. A constant, not an env var: model choice is
 * code, prices are DB rows.
 */
export const OPENAI_TRANSCRIPTION_PLAIN_MODEL = 'gpt-transcribe';

/** OpenAI transcription models that reject `response_format=verbose_json`. */
export const OPENAI_JSON_ONLY_TRANSCRIPTION_MODELS: readonly string[] = [
  'gpt-transcribe',
  'gpt-4o-transcribe',
  'gpt-4o-mini-transcribe',
];

export const OPENAI_RESPONSE_FORMAT_JSON = 'json';
export const OPENAI_RESPONSE_FORMAT_VERBOSE_JSON = 'verbose_json';

/** Temp file name for the ffprobe copy of an audio upload (inside a per-job temp dir). */
export const AUDIO_PROBE_TEMP_NAME = 'audio-probe';

export const OPENAI_TRANSCRIPTION_DEFAULT_BASE_URL = 'https://api.openai.com/v1';
export const GEMINI_TRANSCRIPTION_DEFAULT_BASE_URL =
  'https://generativelanguage.googleapis.com/v1beta';

/**
 * connector-service stores Gemini's base URL as the OpenAI-COMPATIBLE endpoint
 * (`.../v1beta/openai`), because that is what chat execution speaks. The
 * `:generateContent` route that accepts `inline_data` lives one level up, so the
 * adapter strips this suffix before building its URL.
 */
export const GEMINI_OPENAI_COMPAT_SUFFIX = '/openai';

/** Verbatim, no commentary — the model must not summarise the recording. */
export const TRANSCRIPTION_INSTRUCTION =
  'Transcribe the attached audio verbatim. Output only the spoken words as plain text, with no commentary, no summary, no timestamps and no speaker labels. If the audio contains no speech, output nothing.';

export const TRANSCRIPTION_CONNECTOR_TIMEOUT_MS = 10_000;
export const TRANSCRIPTION_PROVIDER_TIMEOUT_MS = 120_000;

/**
 * Short on purpose. The snapshot changes when an admin adds or exposes a
 * connector, and a job that runs a minute after that change should see it; the
 * cache exists to stop a batch of uploads hammering connector-service, not to
 * hold an answer across an operator's afternoon.
 */
export const TRANSCRIPTION_CAPABILITY_CACHE_TTL_MS = 60_000;

/**
 * Prefix of the placeholder `FileProcessingManager` writes for an audio upload.
 * Used in two directions: to BUILD it there, and to RECOGNISE it here, so a row
 * still carrying the placeholder is not mistaken for an already-transcribed one.
 *
 * claw-chat-service needs this exact literal too (`ContextAssemblyManager`'s
 * "still being transcribed" framing) and keeps its own copy — a shared-package
 * export was tried and reverted: touching `@claw/shared-constants` marks EVERY
 * service "affected" for the pre-commit gate, which then requires a generated
 * Prisma client for all 18 of them. A one-line string literal is not worth
 * that fan-out; the two copies are each covered by a test that pins the exact
 * value (`transcription.manager.spec.ts` here,
 * `context-assembly-attachments.spec.ts` in chat-service), so a future edit to
 * either format breaks a test rather than silently drifting.
 */
export const AUDIO_PLACEHOLDER_PREFIX = '[Audio file: ';

/**
 * How many models of ONE provider the walk may offer. Two, so a single wrong
 * catalog row costs one refused call and not the whole job; not more, because
 * a provider that refuses two stable models is not going to accept a third.
 */
export const TRANSCRIPTION_MAX_CANDIDATES_PER_PROVIDER = 2;

/**
 * Providers whose snapshot row only proves "configured": the model actually
 * called is fixed (`OPENAI_TRANSCRIPTION_*_MODEL`), so a second row would be the
 * same call twice, and the row's own name says nothing about stability.
 */
export const TRANSCRIPTION_FIXED_MODEL_PROVIDERS: readonly string[] = ['OPENAI', 'GROQ', 'LOCAL'];

/**
 * Model-key fragments that mark a row as NOT a plain transcription model:
 * preview/experimental releases, other product lines that share the Gemini
 * catalog (image, video, music, embeddings, agents), speech OUTPUT and
 * live/realtime dialog models. Matched case-insensitively on the key.
 *
 * Prod 2026-09-25: `models/antigravity-preview-05-2026` was the snapshot's
 * first GEMINI audio row, Gemini answered every voice note with a 400, and no
 * stable model was ever tried. Such rows are used only when NO stable
 * candidate exists at all.
 */
export const TRANSCRIPTION_UNSTABLE_MODEL_MARKERS: readonly string[] = [
  'preview',
  'exp',
  'antigravity',
  'thinking',
  'live',
  'realtime',
  'native-audio',
  'tts',
  'image',
  'veo',
  'lyria',
  'embedding',
  'gemma',
  'aqa',
  'robotics',
  'computer-use',
  'deep-research',
  'nano-banana',
];

/**
 * Preference inside one provider, best first: the cheapest GA tier that hears
 * audio well, then its bigger sibling. Anything matching neither ranks after.
 * `flash-lite` must precede `flash` — every flash-lite key also contains flash.
 */
export const TRANSCRIPTION_PREFERRED_MODEL_FAMILIES: readonly string[] = ['flash-lite', 'flash'];

/** Exposure value of a row an admin turned on for users; preferred within a rank. */
export const TRANSCRIPTION_EXPOSED_EXPOSURE = 'EXPOSED';

export const TRANSCRIPTION_MODELS_PREFIX = 'models/';

/**
 * Hard ceiling on provider calls for ONE job, retries included. A 429 or a
 * refused model moves the walk on; this is what keeps "move on" from becoming
 * a loop. Three candidates (two per provider at most) plus one backoff retry.
 */
export const TRANSCRIPTION_MAX_PROVIDER_CALLS = 4;

/** Calls one candidate may take: the first, plus one retry after a transient 429. */
export const TRANSCRIPTION_CALLS_PER_CANDIDATE = 2;

/** The single short pause before retrying a transient 429. Once per job, never per provider. */
export const TRANSCRIPTION_RATE_LIMIT_BACKOFF_MS = 2_000;

/**
 * How long a provider that refused its key or credit is not called again. Short, so a topped-up or
 * replaced key works again by itself.
 */
export const TRANSCRIPTION_REFUSED_PROVIDER_COOLDOWN_MS = 60_000;

/** HTTP statuses the failure classifier reads off the provider response. */
export const TRANSCRIPTION_HTTP_STATUS_UNAUTHORIZED = 401;
export const TRANSCRIPTION_HTTP_STATUS_PAYMENT_REQUIRED = 402;
export const TRANSCRIPTION_HTTP_STATUS_FORBIDDEN = 403;
export const TRANSCRIPTION_HTTP_STATUS_NOT_FOUND = 404;
export const TRANSCRIPTION_HTTP_STATUS_TOO_MANY_REQUESTS = 429;

/**
 * OpenAI's marker for "this key has no credit left". A 429 carrying it is not
 * a rate limit and waiting will not fix it (`error.code` / `error.type`).
 */
export const TRANSCRIPTION_QUOTA_EXHAUSTED_CODES: readonly string[] = ['insufficient_quota'];

/** Thrown by the manager when a provider answers with whitespace. */
export const TRANSCRIPTION_EMPTY_TRANSCRIPT_ERROR = 'The provider returned an empty transcript.';
export const TRANSCRIPTION_REFUSAL_ERROR = 'The model answered that it cannot process audio.';

/** A refusal is one or two sentences; a longer answer is speech, however it reads. */
export const TRANSCRIPTION_REFUSAL_MAX_CHARS = 400;
/**
 * How a text-only model says it cannot hear audio. Each pattern names audio as a FILE or INPUT, or the
 * model's own nature, so a speaker saying "I can't hear the audio" is never mistaken for one.
 */
export const TRANSCRIPTION_REFUSAL_PATTERNS: readonly RegExp[] = [
  /\b(?:cannot|can't|unable to|not able to) (?:process|transcribe|listen to|analyze|analyse|access|interpret) (?:the |this |your )?(?:audio|sound) (?:file|recording|content|input|clip|data)/iu,
  /\btext-(?:based|only) (?:interaction|model|assistant|input)/iu,
  /\bas an ai (?:language )?model\b/iu,
  /\b(?:cannot|can't|unable to) (?:transcribe|process) audio\b/iu,
];
/** Whitespace collapsed and curly apostrophes made straight before the patterns run. */
export const TRANSCRIPTION_REFUSAL_WHITESPACE = /\s+/gu;
export const TRANSCRIPTION_REFUSAL_CURLY_APOSTROPHE = /\u2019/gu;

// ---- Gemini generation settings and response reading (2026-09-25) ----

/**
 * Transcription is not creative: temperature 0 on every Gemini call, so a
 * retry of the same audio is not a dice roll.
 */
export const GEMINI_TRANSCRIPTION_TEMPERATURE = 0;

/** `thinkingConfig.thinkingBudget` that switches Gemini 2.5 thinking OFF. */
export const GEMINI_THINKING_BUDGET_OFF = 0;

/**
 * Model-name prefixes (after `models/` is stripped, lower-cased) that ACCEPT
 * `thinkingBudget: 0`. Gemini 2.5 Flash-Lite (and its dated previews) does;
 * 2.5 Pro rejects 0 with a 400 (its minimum is 128); 2.0 has no thinking and
 * 3.x uses `thinkingLevel`, so for anything not listed the field is NOT sent —
 * an unknown model must never 400 on a setting we guessed at.
 *
 * `gemini-2.5-flash` was listed until 2026-11-29. From 2026-12-01 Google serves
 * it with gemini-3.5-flash-lite, which answers 0 with a 400 (live probe), so it
 * keeps its default thinking. 2.5 Flash-Lite is not deprecated.
 *
 * Live 2026-09-25: 2.5 Flash spent 1002 completion tokens on a clip another
 * run did in 453, and once came back 200 with 0 characters of transcript.
 * Thinking buys nothing for verbatim transcription and eats the hold ceiling.
 */
export const GEMINI_THINKING_OFF_MODEL_PREFIXES: readonly string[] = ['gemini-2.5-flash-lite'];

/** Gemini `finishReason` for a response cut off at `maxOutputTokens`. */
export const GEMINI_FINISH_REASON_MAX_TOKENS = 'MAX_TOKENS';

/**
 * Gemini `finishReason` values that mean the provider BLOCKED the output
 * (safety, recitation, policy, PII). Terminal: a second model under the same
 * policy would block again, and the user is told why instead of "empty".
 */
export const GEMINI_BLOCKED_FINISH_REASONS: readonly string[] = [
  'SAFETY',
  'RECITATION',
  'PROHIBITED_CONTENT',
  'BLOCKLIST',
  'SPII',
  'IMAGE_SAFETY',
];

/** Log-side reasons carried by `TranscriptionResponseError` (never shown raw to a user). */
export const TRANSCRIPTION_THOUGHT_ONLY_ERROR =
  'The provider returned only reasoning parts and no transcript.';
export const TRANSCRIPTION_TRUNCATED_ERROR =
  'The provider stopped at the output-token ceiling (MAX_TOKENS) before the transcript finished.';
export const TRANSCRIPTION_BLOCKED_ERROR_PREFIX = 'The provider blocked the response';

// ---- What the USER is told ----
// Stored in `extractionError` and relayed by chat-service to the model, which
// answers in the user's language. Never a raw transport string: the old
// "Audio transcription failed: Request failed with status code 429" reached a
// user verbatim on 2026-09-25. The raw reason stays in the log.

/** Every provider we could reach was rate-limited. */
export const TRANSCRIPTION_PROVIDER_BUSY_MESSAGE =
  'The transcription service is busy right now — please try again in a minute.';

/** A provider's account is out of quota; retrying soon will not help. */
export const TRANSCRIPTION_PROVIDER_UNAVAILABLE_MESSAGE =
  'Audio transcription is temporarily unavailable. Please try again later.';

/** Every model tried refused the audio — a catalog problem for an administrator. */
export const TRANSCRIPTION_NO_USABLE_MODEL_MESSAGE =
  'Audio transcription is unavailable: none of the configured models accepted this recording. Ask an administrator to check the transcription connectors.';

/**
 * The provider declined under its content policy (SAFETY, RECITATION, …).
 * Terminal: another model under the same policy would decline again.
 */
export const TRANSCRIPTION_CONTENT_BLOCKED_MESSAGE =
  'Audio transcription failed: the transcription service declined to transcribe this recording under its content policy.';

/** Every answer we got was cut off at the output ceiling. */
export const TRANSCRIPTION_INCOMPLETE_MESSAGE =
  'Audio transcription failed: the transcription service stopped before the transcript was complete. Try a shorter recording.';

/** Any other provider failure. */
export const TRANSCRIPTION_PROVIDER_FAILED_MESSAGE =
  'Audio transcription failed because the transcription service returned an error. Please try again later.';

export const TRANSCRIPTION_NO_CAPABLE_CONNECTOR_MESSAGE =
  'Audio transcription is unavailable: no connector with an audio-capable model is configured. Ask an administrator to enable one.';

/**
 * Phrases a provider uses to say "this exact model does not accept audio",
 * as opposed to a transport failure, rate limit or auth problem. Matched
 * case-insensitively against the provider's own error body (see
 * `extractTranscriptionErrorMessage`), never against the generic axios
 * transport message ("Request failed with status code 400"), which carries
 * none of this.
 *
 * This is what lets `TranscriptionManager` fall through to the next
 * candidate in `TRANSCRIPTION_PROVIDER_PRIORITY` instead of recording a
 * hard failure: a model-catalog mismatch (a row wrongly marked
 * `supportsAudio: true`) is recoverable by trying the next provider: a
 * genuine provider outage or a bad recording is not, and must still fail.
 */
export const TRANSCRIPTION_MODALITY_REJECTION_MARKERS: readonly string[] = [
  'modality is not enabled',
  'audio input modality',
];

/**
 * The most audio one job will send to a provider.
 *
 * Twelve megabytes, which is roughly 25 minutes of the Opus a browser records
 * by default and about 12 minutes of a 128 kbps MP3.
 *
 * This is a COST limit, not a storage one. The upload cap is 50MB measured in
 * bytes, and compressed speech is small: 50MB is something like four hours of
 * voice, and four hours of audio is four hours of transcription billed to the
 * account that dropped one file in. Nothing else in the pipeline would have
 * noticed — the upload succeeds, the job succeeds, and the bill arrives later.
 *
 * A byte ceiling is an approximation of the duration ceiling we actually want.
 * Measuring duration means decoding the container for every format we accept,
 * which is a real dependency for a guard whose job is to refuse obvious abuse;
 * bytes are the honest 80% until that is worth doing. The in-browser recorder
 * already caps itself at five minutes, so this is about UPLOADED files.
 */
export const MAX_TRANSCRIBABLE_AUDIO_BYTES = 12 * 1024 * 1024;

export const TRANSCRIPTION_TOO_LARGE_MESSAGE =
  'This recording is too long to transcribe automatically. Upload a shorter clip, or split it into parts.';

/** Reading a `gemini-transcribe-1` word offset such as "0.120s" into whole milliseconds. */
export const TRANSCRIPT_MS_PER_SECOND = 1000;
export const TRANSCRIPT_OFFSET_PATTERN = /^(\d+\.?\d*)s$/u;
