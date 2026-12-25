import { type PaygFinalizeUsage, type PaygReleaseReason } from '@claw/shared-entitlements';
import { BillingErrorCode } from '@claw/shared-types';
import { TranscriptionCreditRefusalCode } from '../../../common/enums';
import {
  GEMINI_AUDIO_TOKENS_PER_SECOND,
  TRANSCRIPTION_CREDIT_CHECK_UNAVAILABLE_MESSAGE,
  TRANSCRIPTION_INSUFFICIENT_CREDIT_MESSAGE,
  TRANSCRIPTION_PAYG_CHARS_PER_TOKEN,
  TRANSCRIPTION_PAYG_INSTRUCTION_TOKENS,
  TRANSCRIPTION_PAYG_MAX_AUDIO_SECONDS,
  TRANSCRIPTION_PAYG_MIN_AUDIO_BYTES_PER_SECOND,
  TRANSCRIPTION_PAYG_MIN_AUDIO_SECONDS,
  TRANSCRIPTION_PAYG_OUTPUT_TOKEN_HEADROOM,
  TRANSCRIPTION_PAYG_OUTPUT_TOKENS_PER_SECOND,
  TRANSCRIPTION_PAYG_PER_SECOND_MODELS,
  TRANSCRIPTION_PAYG_PER_SECOND_PROVIDERS,
  TRANSCRIPTION_PAYG_REQUEST_ID_PREFIX,
  TRANSCRIPTION_PAYG_TIMEOUT_ERROR_CODES,
  TRANSCRIPTION_PLAN_LIMIT_MESSAGE,
} from '../constants/transcription-payg.constants';
import {
  OPENAI_JSON_ONLY_TRANSCRIPTION_MODELS,
  TRANSCRIPT_MS_PER_SECOND,
} from '../constants/transcription.constants';
import {
  type TranscriptionCreditRefusal,
  type TranscriptionProviderResult,
} from '../types/transcription.types';

// None of these functions touch money. They size QUANTITIES (seconds, tokens)
// that auth-service prices; every value is an integer before it leaves here.

/**
 * The idempotency key of one paid provider attempt. Stable across a
 * redelivered job (the same attempt reuses its open hold) and distinct per
 * provider call: a fall-through to a second provider, a second model of the
 * same provider, and the one 429 retry are each their own paid call. The
 * first call to a provider keeps the bare `…:PROVIDER` form; the n-th adds
 * `:n`.
 */
export function transcriptionRequestId(
  fileId: string,
  provider: string,
  scope?: string,
  providerAttempt?: number,
  prefix: string = TRANSCRIPTION_PAYG_REQUEST_ID_PREFIX,
): string {
  const base =
    scope === undefined
      ? `${prefix}:${fileId}:${provider}`
      : `${prefix}:${fileId}:${scope}:${provider}`;
  return providerAttempt === undefined || providerAttempt <= 1
    ? base
    : `${base}:${String(providerAttempt)}`;
}

function clampSeconds(seconds: number): number {
  return Math.min(
    TRANSCRIPTION_PAYG_MAX_AUDIO_SECONDS,
    Math.max(TRANSCRIPTION_PAYG_MIN_AUDIO_SECONDS, seconds),
  );
}

/**
 * The LONGEST the clip could be, from its byte size and an assumed bitrate
 * floor. Rounded up and bounded to the wire's range.
 */
export function estimateWorstCaseAudioSeconds(sizeBytes: number): number {
  const bytes = Math.max(0, Math.floor(sizeBytes));
  return clampSeconds(Math.ceil(bytes / TRANSCRIPTION_PAYG_MIN_AUDIO_BYTES_PER_SECOND));
}

/**
 * Seconds to hold for: the MEASURED length when the caller has one (a video's
 * track, from ffprobe), rounded up and bounded; otherwise the byte-derived
 * worst case.
 */
export function holdAudioSeconds(sizeBytes: number, measuredSeconds?: number): number {
  return measuredSeconds !== undefined && Number.isFinite(measuredSeconds) && measuredSeconds > 0
    ? clampSeconds(Math.ceil(measuredSeconds))
    : estimateWorstCaseAudioSeconds(sizeBytes);
}

/** Gemini prompt tokens for a clip of `seconds`: audio tokens plus the instruction. */
export function estimateGeminiPromptTokens(seconds: number): number {
  return seconds * GEMINI_AUDIO_TOKENS_PER_SECOND + TRANSCRIPTION_PAYG_INSTRUCTION_TOKENS;
}

/** The audio part of a Gemini prompt for a clip of `seconds`: priced at the audio rate. */
export function estimateGeminiAudioTokens(seconds: number): number {
  return seconds * GEMINI_AUDIO_TOKENS_PER_SECOND;
}

/** Output ceiling requested for a token-priced transcript of `seconds`. */
export function estimateTranscriptOutputTokens(seconds: number): number {
  return (
    seconds * TRANSCRIPTION_PAYG_OUTPUT_TOKENS_PER_SECOND + TRANSCRIPTION_PAYG_OUTPUT_TOKEN_HEADROOM
  );
}

/**
 * Seconds to settle a per-second transcription on, rounded up to a whole second, from what is
 * certain: the provider's own `duration`, else the length measured from the audio that was sent,
 * else the last word's end. NEVER the byte-derived worst case (that may size a hold, not a
 * charge); undefined when nothing is certain, and the caller then settles nothing.
 */
export function settledAudioSeconds(
  result: Pick<TranscriptionProviderResult, 'durationSeconds' | 'words'>,
  knownSeconds?: number,
): number | undefined {
  const { durationSeconds } = result;
  if (
    typeof durationSeconds === 'number' &&
    Number.isFinite(durationSeconds) &&
    durationSeconds > 0
  ) {
    return clampSeconds(Math.ceil(durationSeconds));
  }
  if (knownSeconds !== undefined && Number.isFinite(knownSeconds) && knownSeconds > 0) {
    return clampSeconds(Math.ceil(knownSeconds));
  }
  const lastEndMs = Math.max(0, ...(result.words ?? []).map((word) => word.endMs));
  return lastEndMs > 0 ? clampSeconds(Math.ceil(lastEndMs / TRANSCRIPT_MS_PER_SECOND)) : undefined;
}

/**
 * Whether a per-second call can be settled on something certain when the clip's length was not
 * measured before the hold: the provider's own `duration` (Groq, whisper-1, the local container) or
 * word times (gemini-transcribe-1). `gpt-transcribe` reports neither, so without a measured length
 * it is not asked. A token-priced row settles on reported tokens and never needs a length.
 */
export function reportsOwnAudioLength(provider: string, model: string): boolean {
  return (
    provider.toUpperCase() !== 'OPENAI' || !OPENAI_JSON_ONLY_TRANSCRIPTION_MODELS.includes(model)
  );
}

/**
 * Token usage to settle a Gemini transcription on. The reported
 * `usageMetadata` when present; otherwise the reserved prompt estimate plus a
 * character-derived completion count, so a missing usage block is never $0.
 */
export function measuredTokenUsage(
  result: TranscriptionProviderResult,
  reservedPromptTokens: number,
): PaygFinalizeUsage {
  return (
    result.usage ?? {
      promptTokens: reservedPromptTokens,
      // The reserved prompt is the audio plus the instruction.
      audioPromptTokens: Math.max(0, reservedPromptTokens - TRANSCRIPTION_PAYG_INSTRUCTION_TOKENS),
      completionTokens: Math.ceil(result.text.length / TRANSCRIPTION_PAYG_CHARS_PER_TOKEN),
      cachedPromptTokens: 0,
      reasoningTokens: 0,
    }
  );
}

/**
 * True when this transcription is priced per second of audio: every call of a per-second provider,
 * and the named per-second models of a token-priced one (`gemini-transcribe-1`). With no model
 * given, only the provider decides (a Gemini chat row is token-priced).
 */
export function isPerSecondPricedProvider(provider: string, model?: string): boolean {
  if (TRANSCRIPTION_PAYG_PER_SECOND_PROVIDERS.includes(provider.toUpperCase())) {
    return true;
  }
  const key = model?.toLowerCase().replace(/^models\//u, '');
  return key !== undefined && TRANSCRIPTION_PAYG_PER_SECOND_MODELS.includes(key);
}

/**
 * Maps the meter's refusal onto the two reasons a user is shown.
 *
 * "The check could not run" (meter unreachable, model unpriced) is NOT "you
 * have no credit": telling a funded user to top up during an auth outage sends
 * them to pay for nothing. Every other refusal is a balance one.
 */
export function transcriptionRefusalCode(
  errorCode: BillingErrorCode,
): TranscriptionCreditRefusalCode {
  return errorCode === BillingErrorCode.PAYG_PRICING_UNAVAILABLE ||
    errorCode === BillingErrorCode.PAYG_MODEL_UNPRICED
    ? TranscriptionCreditRefusalCode.CREDIT_CHECK_UNAVAILABLE
    : TranscriptionCreditRefusalCode.INSUFFICIENT_CREDIT;
}

/**
 * The readable refusal recorded on the row for `code`. A monthly plan limit is published under its own billing
 * code; the row keeps only the sentence, which `transcriptionCreditRefusalOf` reads back as that code.
 */
export function transcriptionRefusal(
  code: TranscriptionCreditRefusalCode,
  errorCode?: BillingErrorCode,
): TranscriptionCreditRefusal {
  if (errorCode === BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED) {
    return {
      reasonCode: TranscriptionCreditRefusalCode.PLAN_LIMIT_REACHED,
      reason: TRANSCRIPTION_PLAN_LIMIT_MESSAGE,
    };
  }
  return {
    reasonCode: code,
    reason:
      code === TranscriptionCreditRefusalCode.CREDIT_CHECK_UNAVAILABLE
        ? TRANSCRIPTION_CREDIT_CHECK_UNAVAILABLE_MESSAGE
        : TRANSCRIPTION_INSUFFICIENT_CREDIT_MESSAGE,
  };
}

/** Why a hold goes back: a provider timeout is reported as one, anything else as an error. */
export function transcriptionReleaseReason(error: unknown): PaygReleaseReason {
  const code =
    typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
  return typeof code === 'string' && TRANSCRIPTION_PAYG_TIMEOUT_ERROR_CODES.includes(code)
    ? 'TIMEOUT'
    : 'PROVIDER_ERROR';
}
