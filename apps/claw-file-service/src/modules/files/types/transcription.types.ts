import { type PaygHold } from '@claw/shared-entitlements';
import { type PaygSurface } from '@claw/shared-types';
import { type TranscriptSegment } from './video-processing.types';
import {
  type TranscriptionAttemptStatus,
  type TranscriptionCreditRefusalCode,
  type TranscriptionFailureKind,
  type TranscriptionReserveStatus,
  type TranscriptionUnusableReason,
} from '../../../common/enums';

// B6b — audio transcription types.
//
// file-service must not import connector-service's own `connectors.types`
// (cross-service type coupling); these are the narrow read models of the two
// internal endpoints it actually consumes.

/** One row of `GET /api/v1/internal/connectors/models-snapshot`. */
export interface TranscriptionSnapshotEntry {
  provider: string;
  modelKey: string;
  /**
   * Built by connector-service's `ModelsSnapshotManager`; contains the string
   * `'AUDIO'` when the underlying row has `supportsAudio`.
   */
  modalitiesIn?: string[];
  /**
   * Not currently emitted by the snapshot, read defensively so the lookup keeps
   * working if the raw capability flag is ever surfaced directly.
   */
  supportsAudio?: boolean;
  /** `EXPOSED` when an admin turned the row on for users; preferred within a rank. */
  exposure?: string;
}

export interface TranscriptionSnapshotResponse {
  models: TranscriptionSnapshotEntry[];
}

/** `GET /api/v1/internal/connectors/config?provider=…`. */
export interface TranscriptionConnectorConfig {
  provider: string;
  apiKey: string;
  baseUrl?: string;
}

/** The routing decision: which provider/model will be asked to transcribe. */
export interface TranscriptionCapability {
  provider: string;
  model: string;
}

/**
 * Token usage a provider REPORTED for one transcription. `cachedPromptTokens`
 * and `reasoningTokens` are SUBSETS of `promptTokens` / `completionTokens`,
 * the same convention the PAYG finalize wire uses.
 */
export interface TranscriptionTokenUsage {
  promptTokens: number;
  completionTokens: number;
  cachedPromptTokens: number;
  reasoningTokens: number;
  /** The AUDIO part of `promptTokens`, priced at the model's audio input rate where it has one. */
  audioPromptTokens?: number;
  /** Audio served from the prompt cache: part of both cached and audio prompt tokens. */
  cachedAudioPromptTokens?: number;
}

/** One spoken word with its start and end, in whole milliseconds from the start of the audio. */
export interface TranscriptWord {
  startMs: number;
  endMs: number;
  text: string;
}

/**
 * What one adapter call produced. `text` is the transcript; the other two are
 * the MEASURED quantities PAYG settles on (rule 37 item 17): Gemini reports
 * `usage`, OpenAI's `verbose_json` reports the clip's `durationSeconds`.
 * Either may be absent when the provider omitted it.
 */
export interface TranscriptionProviderResult {
  text: string;
  usage?: TranscriptionTokenUsage;
  durationSeconds?: number;
  /** OpenAI `verbose_json` segments, in ms. Absent for Gemini (it has no segment API). */
  segments?: TranscriptSegment[];
  /** Word times, only from a model that returns them (never guessed). */
  words?: TranscriptWord[];
  /** Language the provider detected (OpenAI `verbose_json`). Absent when not reported. */
  language?: string;
}

/** A transcription adapter. Every provider implementation has this shape. */
export type TranscriptionAdapter = (
  baseUrl: string,
  apiKey: string,
  base64: string,
  mimeType: string,
  model: string,
  maxOutputTokens?: number,
  instruction?: string,
) => Promise<TranscriptionProviderResult>;

/** One provider attempt, as the PAYG meter needs to see it. */
export interface TranscriptionMeterInput {
  userId: string;
  fileId: string;
  provider: string;
  model: string;
  sizeBytes: number;
  /**
   * MEASURED seconds (a video's track, from ffprobe). When present the hold is
   * sized on it instead of the byte-derived worst case.
   */
  audioSeconds?: number;
  /** Extra request-id scope (`video-audio`) so a derived track never collides with an upload. */
  requestScope?: string;
  /**
   * 1-based count of calls to THIS provider within the job. The second call
   * (another model, or the one 429 retry) gets its own request id, so each
   * real provider call is its own hold.
   */
  providerAttempt?: number;
  /**
   * Which product surface the spend is booked to. Absent = TRANSCRIPTION (an
   * attachment). The stateless read sets TRANSCRIPTION_READ.
   */
  surface?: PaygSurface;
}

/**
 * One transcription request as the candidate loop sees it: the audio, who
 * pays, and how the request id is scoped. The audio-upload path fills the
 * first five; the video path adds the measured seconds, a scope and its own
 * timestamped instruction.
 */
export interface TranscriptionRequestContext {
  fileId: string;
  userId: string;
  base64: string;
  /** The bytes as uploaded, when `base64` was loudness-normalised: levels are read from these. */
  sourceBase64?: string;
  mimeType: string;
  sizeBytes: number;
  audioSeconds?: number;
  requestScope?: string;
  instruction?: string;
  /**
   * True for a video's derived audio: a model that gives times is asked first. A provider that
   * gives none (OpenAI's gpt-transcribe) is still asked after them, so the track gets a transcript.
   */
  needsSegments?: boolean;
  /** A video cancel: aborts the provider call and releases (never finalizes) the hold. */
  signal?: AbortSignal;
  /** PAYG surface to book the attempts to; absent = TRANSCRIPTION. */
  surface?: PaygSurface;
  /**
   * ADR-221 — the PLATFORM pays (Live Intelligence chunks): no wallet hold is
   * taken, and an empty answer completes with an empty transcript instead of
   * failing over. `userId` is then a service-scoped label, never a wallet.
   */
  platformPaid?: boolean;
  /** Epoch ms by which every provider call of the walk must have ended (a chunk's caller). */
  deadlineAt?: number;
  /** True once whoever asked has hung up: no further paid call is started. */
  hasCallerLeft?: () => boolean;
  /** A platform-paid walk longer than a chunk (ADR-251): the measured length an unanswered call is bounded by. */
  maxAudioSeconds?: number;
  /** OpenAI-compatible `language` (ISO 639-1) for a chunk. Absent = the adapter sends none. */
  speechLanguage?: string;
  /** OpenAI-compatible `prompt` (already cleaned background text) for a chunk. */
  speechPrompt?: string | undefined;
  /** Overrides the job-wide provider call limit (a second listening takes exactly one call). */
  maxProviderCalls?: number;
}

/** What the OpenAI-compatible adapter may add to its form: both optional, never both empty strings. */
export interface OpenAiSpeechHints {
  language?: string;
  prompt?: string;
  /** Ask for word and segment times (Groq's `timestamp_granularities[]`). */
  wordTimes?: boolean;
}

/** The provider and model one call went to. */
export interface TranscriptionCalledModel {
  provider: string;
  model: string;
}

/** What one candidate call leaves behind for the walk when it did not return an answer. */
export interface TranscriptionCallTrace {
  /** Set when a SENT call has no outcome: the provider may have billed it. */
  unanswered: TranscriptionUnansweredCall | null;
}

/** Why a sent call has no outcome, and the most it could have been billed for. */
export interface TranscriptionUnansweredCall {
  reason: TranscriptionUnusableReason;
  bound: TranscriptionProviderResult;
}

/** A readable credit refusal, recorded on the row instead of a transcript. */
export interface TranscriptionCreditRefusal {
  reasonCode: TranscriptionCreditRefusalCode;
  reason: string;
  /**
   * True when the refusal is that this model has no price. Nothing was held and no provider was
   * called, so the walk may go on to the next vendor; only a walk that ends with nothing says it.
   */
  isUnpriced?: boolean;
}

/**
 * A hold on one attempt, plus the quantities it was sized on. The finalize
 * falls back to these when the provider omits its own measurement, so a
 * missing `duration` or `usageMetadata` is never settled as $0.
 */
export interface TranscriptionMeterHold {
  hold: PaygHold;
  provider: string;
  /** The model the hold was priced on: it decides per-second or per-token settling. */
  model: string;
  requestId: string;
  /** The seconds the hold was SIZED on: a worst case when the length was not measured. Never settled on. */
  reservedAudioSeconds: number;
  /** The length measured from the audio sent (ffprobe); absent when it could not be read. */
  measuredAudioSeconds?: number;
  reservedPromptTokens: number;
  /** The surface the hold was taken on, for the settle/release log lines. */
  surface: PaygSurface;
}

/** The hold for one attempt. */
export interface TranscriptionReserveHeld {
  status: TranscriptionReserveStatus.HELD;
  meterHold: TranscriptionMeterHold;
}

/** No hold: the attempt must not call the provider. */
export interface TranscriptionReserveRefused extends TranscriptionCreditRefusal {
  status: TranscriptionReserveStatus.REFUSED;
}

/**
 * The hold for one attempt, or why there is none. A refusal is a RESULT, not a
 * throw, so the candidate loop cannot mistake it for a provider failure and
 * fall through to a second paid provider.
 */
export type TranscriptionReserveOutcome = TranscriptionReserveHeld | TranscriptionReserveRefused;

/** The bytes a level is measured on. */
export type TranscriptionAudioBytes = Pick<TranscriptionRequestContext, 'base64' | 'sourceBase64'>;

export interface TranscriptionAttemptCompleted {
  status: TranscriptionAttemptStatus.COMPLETED;
  /** Trimmed; `''` when the call heard no speech. */
  transcript: string;
  result: TranscriptionProviderResult;
  /** The billed answer that held no words: the user is not charged, the platform books it. */
  noSpeechBilled?: TranscriptionProviderResult;
}

export interface TranscriptionAttemptRefused extends TranscriptionCreditRefusal {
  status: TranscriptionAttemptStatus.REFUSED;
}

/** The caller's AbortSignal fired. `holdReleased`: a hold existed and went back as CANCELLED. */
export interface TranscriptionAttemptCancelled {
  status: TranscriptionAttemptStatus.CANCELLED;
  holdReleased: boolean;
  /** Set when the provider's answer had already arrived: it was billed and nobody receives it. */
  billed?: TranscriptionProviderResult;
}

/** How one candidate attempt ended when it did not throw. */
export type TranscriptionAttemptOutcome =
  TranscriptionAttemptCompleted | TranscriptionAttemptRefused | TranscriptionAttemptCancelled;

/**
 * One provider call that was billed (a 200) and gave the user nothing: cut off, blocked, empty,
 * reasoning only, a model's refusal, or an answer after a cancel. No user is ever charged for it.
 */
export interface TranscriptionUnusableCall {
  provider: string;
  model: string;
  reason: TranscriptionUnusableReason;
  /** What the provider answered: the usage it reported, and whatever text it sent. */
  result: TranscriptionProviderResult;
  /** True when it never answered: `result` is then the bound, not a measurement. */
  estimated?: boolean;
}

/** Which candidate the loop ended on, for the event and the log. */
export interface TranscriptionRunTarget {
  capability: TranscriptionCapability;
  model: string;
}

/**
 * How the whole candidate loop ended. The loop never writes the row: the
 * audio-upload path and the video path each own their single write.
 */
export type TranscriptionRunOutcome = TranscriptionCandidateOutcome & {
  /** Every billed call of the walk whose answer was not used, in call order. */
  unusableCalls: readonly TranscriptionUnusableCall[];
};

/** How one candidate's turn ended, before the walk's billed calls are attached. */
export type TranscriptionCandidateOutcome =
  | (TranscriptionRunTarget & TranscriptionAttemptCompleted)
  | (TranscriptionRunTarget & TranscriptionAttemptRefused)
  | (TranscriptionRunTarget & TranscriptionAttemptCancelled)
  | (TranscriptionRunTarget & {
      status: TranscriptionAttemptStatus.FAILED;
      reason: string;
      /** A content-policy block with nothing temporary before it: asking again only pays again. */
      isPermanent: boolean;
      /** Every provider refused its key or its credit: no retry helps until an admin fixes it. */
      isEveryProviderRefused?: boolean;
    });

/**
 * The candidate walk's bookkeeping for one job. Mutated as calls happen; lives
 * only for the duration of `runCandidates`.
 */
/** A provider that refused its key or credit, and until when it is not called. */
export interface TranscriptionProviderRefusal {
  kind: TranscriptionFailureKind;
  until: number;
}

export interface TranscriptionWalkState {
  /** Provider calls made so far, retries included. */
  calls: number;
  /** Whether the one backoff this job may take has been taken. */
  backoffUsed: boolean;
  /** The first answer that held no words. A second one, or nobody else to ask, makes it "no speech". */
  wordless: (TranscriptionRunTarget & TranscriptionAttemptCompleted) | null;
  /** Providers that must not be called again (quota gone, or rate-limited twice). */
  blockedProviders: Set<string>;
  /** Calls made per provider, for the request-id suffix. */
  providerCalls: Map<string, number>;
  /** Billed calls whose answer was not used. */
  unusable: TranscriptionUnusableCall[];
  /** Every recoverable failure kind seen, to pick the message if the walk runs dry. */
  seen: Set<TranscriptionFailureKind>;
  /** The candidate the walk touched last, for the event and the log. */
  last: TranscriptionCapability;
  /** The first candidate refused for having no price: the answer if no later vendor answers. */
  unpriced: (TranscriptionRunTarget & TranscriptionAttemptRefused) | null;
}

// ---- Provider response read models ----
// The adapters live in `*.adapter.ts`, where ESLint forbids inline interface
// declarations, so the shapes they parse are owned here.

/** `thought: true` marks a reasoning part — never transcript text. */
export interface GeminiPart {
  text?: string;
  thought?: boolean;
}

export interface GeminiCandidate {
  content?: { parts?: GeminiPart[] };
  /** `STOP`, `MAX_TOKENS`, `SAFETY`, `RECITATION`, … — Gemini's own vocabulary. */
  finishReason?: string;
}

/** Set when Gemini refused the PROMPT itself; then there are no candidates. */
export interface GeminiPromptFeedback {
  blockReason?: string;
}

/** Gemini 2.5 thinking control. Sent only where the model accepts it. */
export interface GeminiThinkingConfig {
  thinkingBudget: number;
}

/** The `generationConfig` the transcription adapter sends. */
export interface GeminiGenerationConfig {
  temperature: number;
  maxOutputTokens?: number;
  thinkingConfig?: GeminiThinkingConfig;
}

/**
 * What the adapter read out of one `generateContent` answer, before deciding
 * whether it is a transcript. `text` joins non-thought parts only.
 */
export interface GeminiResponseReading {
  text: string;
  /** Characters that were in `thought: true` parts — counted, never logged. */
  thoughtCharacters: number;
  finishReason?: string;
  blockReason?: string;
}

/** Gemini's `usageMetadata`. `candidatesTokenCount` EXCLUDES thinking tokens. */
export interface GeminiUsageMetadata {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
  cachedContentTokenCount?: number;
}

export interface GeminiGenerateContentResponse {
  candidates?: GeminiCandidate[];
  usageMetadata?: GeminiUsageMetadata;
  promptFeedback?: GeminiPromptFeedback;
}

/** `response_format: verbose_json` — `duration` is the clip length in seconds. */
export interface OpenAiTranscriptionResponse {
  text?: string;
  duration?: number;
  language?: string;
  segments?: OpenAiTranscriptionSegment[];
  words?: OpenAiTranscriptionWord[];
}

/** One `verbose_json` word; `start`/`end` are seconds from the start. */
export interface OpenAiTranscriptionWord {
  word?: string;
  start?: number;
  end?: number;
}

/** One `verbose_json` segment; `start`/`end` are seconds from the start. */
export interface OpenAiTranscriptionSegment {
  start?: number;
  end?: number;
  text?: string;
}

// ---- gemini-transcribe-1 (Interactions API) read models ----

/** One `word_info` annotation; offsets are strings of seconds with an `s` suffix ("0.120s"). */
export interface GeminiTranscribeAnnotation {
  type?: string;
  text?: string;
  language_code?: string;
  start_offset?: string;
  end_offset?: string;
}

export interface GeminiTranscribeContent {
  type?: string;
  text?: string;
  annotations?: GeminiTranscribeAnnotation[];
}

export interface GeminiTranscribeStep {
  type?: string;
  content?: GeminiTranscribeContent[];
}

export interface GeminiTranscribeResponse {
  id?: string;
  status?: string;
  steps?: GeminiTranscribeStep[];
}
