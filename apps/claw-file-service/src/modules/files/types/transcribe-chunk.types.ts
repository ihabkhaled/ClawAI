import {
  type TranscriptionMetricSource,
  type TranscriptionUnusableReason,
} from '../../../common/enums';
import { type TranscriptionProviderResult } from './transcription.types';

// ADR-221 — platform-paid chunk transcription (Live Intelligence).

/** What one payer name of the route stands for (`TRANSCRIBE_CHUNK_PAYERS`). */
export interface TranscribeChunkPayerProfile {
  userId: string;
  labelPrefix: string;
  metricSource: TranscriptionMetricSource;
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
}

/** What the cost estimate needs from one completed provider call. */
export interface ChunkCostInput {
  provider: string;
  /** Seconds the clip measured (ffprobe), when known. */
  measuredSeconds?: number;
  sizeBytes: number;
  result: TranscriptionProviderResult;
}
