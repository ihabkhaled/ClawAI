import { type PaygSurface } from '@claw/shared-types';
import {
  type TranscriptionMetricSource,
  type TranscriptionUnusableReason,
} from '../../../common/enums';
import { type TranscriptionProviderResult, type TranscriptWord } from './transcription.types';

// ADR-221 — platform-paid chunk transcription (Live Intelligence).

/** What one payer name of the route stands for (`TRANSCRIBE_CHUNK_PAYERS`). */
export interface TranscribeChunkPayerProfile {
  userId: string;
  labelPrefix: string;
  metricSource: TranscriptionMetricSource;
  /** How long this caller waits when it states nothing (`x-caller-timeout-ms`). */
  callerTimeoutMs: number;
  /** The platform ledger's surface for a call this payer's caller can no longer book. */
  surface: PaygSurface;
  /** True when this payer's captions need a time for every word: only a word-time model may serve it. */
  needsWordTimes: boolean;
}

/** Who waits for a chunk reply. */
export interface TranscribeChunkCaller {
  /** The caller's stated patience; absent = its payer's own. */
  timeoutMs?: number;
  /** True once the caller hung up: it can book nothing any more. */
  hasLeft: () => boolean;
  /**
   * `listener` runs once if the reply is never written: at once when the caller already left, else
   * when it leaves before or while the reply is sent. Never when the reply was written.
   */
  onUndelivered: (listener: () => void) => void;
}

/** What `watchTranscribeCaller` reads of the HTTP response. */
export interface TranscribeResponseSocket {
  on: (event: 'close', listener: () => void) => unknown;
  readonly writableFinished: boolean;
  readonly destroyed: boolean;
}

/** `POST /internal/files/transcribe-chunk` 200 body. */
export interface TranscribeChunkResult {
  /** Trimmed transcript; `''` when `noSpeech`. Never invented. */
  text: string;
  /** Provider-detected language, or null when the provider did not report one. */
  language: string | null;
  provider: string;
  model: string | null;
  /** Measured (ffprobe) seconds, else the provider's, else 0. */
  durationSeconds: number;
  /** Platform cost ESTIMATE in integer micro-USD; 0 for LOCAL or an unpriced model. */
  costMicroUsd: number;
  /** False when the rate card could not be read: `costMicroUsd` is then 0, not a measurement. */
  costKnown: boolean;
  /** The provider answered with no text: a gap, not a failure. */
  noSpeech: boolean;
  /**
   * Earlier calls of this request that the provider billed and whose answer was not used. Their
   * cost is NOT part of `costMicroUsd`: the caller books each one once. The same list rides the
   * error body of a refusal.
   */
  failedAttempts: TranscribeChunkFailedAttempt[];
  /** Word times, only when the model that answered returns them and the payer needs them. */
  words?: TranscriptWord[];
}

/** One billed provider call that gave nothing usable, as platform cost. */
export interface TranscribeChunkFailedAttempt {
  provider: string;
  model: string | null;
  reason: TranscriptionUnusableReason;
  /** Seconds of audio the call was given. */
  durationSeconds: number;
  /** Tokens the provider reported; null when it reported none (a per-second model). */
  inputTokens: number | null;
  outputTokens: number | null;
  /** The same estimate as `TranscribeChunkResult.costMicroUsd`. */
  costMicroUsd: number;
  costKnown: boolean;
  /** True when the call never answered: the cost is the most it could have been, not its usage. */
  estimated: boolean;
}

/** What pricing one billed call needs to know about the audio it was given. */
export interface TranscriptionPricedAudio {
  sizeBytes: number;
  measuredSeconds?: number;
}

/** One row of `transcription_platform_costs`. No user, file or text. */
export interface TranscriptionPlatformCostRow {
  surface: string;
  provider: string;
  model: string;
  reason: string;
  durationSeconds: number;
  inputTokens: number | null;
  outputTokens: number | null;
  /** Null when the rate card could not be read: unknown is not zero. */
  costMicroUsd: bigint | null;
  /** True for a call whose usage is unknown: the cost is a bounded estimate. */
  estimated: boolean;
}

/** What the cost estimate needs from one completed provider call. */
export interface ChunkCostInput {
  provider: string;
  /** The model called: a per-second model of a token-priced provider is read from it. */
  model?: string;
  /** Seconds the clip measured (ffprobe), when known. */
  measuredSeconds?: number;
  sizeBytes: number;
  result: TranscriptionProviderResult;
}
