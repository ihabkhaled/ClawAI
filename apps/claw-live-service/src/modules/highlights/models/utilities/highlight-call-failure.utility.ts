import { HighlightErrorCode, HighlightPauseReason } from '@claw/shared-types';

import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import type {
  HighlightModelFailure,
  HighlightModelPaused,
} from '../../contracts/types/highlight-model.types';
import {
  HIGHLIGHT_CHAT_METER_UNAVAILABLE_CODE,
  HIGHLIGHT_CHAT_NOT_DIALLED_CODE,
  HIGHLIGHT_CHAT_NOT_PRICED_CODE,
  HIGHLIGHT_CHAT_NOT_VISION_CODE,
  HIGHLIGHT_CHAT_PLATFORM_REFUSALS,
  HIGHLIGHT_CHAT_PROVIDER_EXHAUSTED_CODE,
  HIGHLIGHT_CHAT_QUOTA_CODE_PREFIX,
  HIGHLIGHT_CHAT_UNPRICED_CODE,
  HIGHLIGHT_CHAT_UNUSABLE_CODES,
  HIGHLIGHT_NOT_SENT_ERROR_CODES,
} from '../constants/highlight-models.constants';
import { HighlightChatOutcomeKind } from '../enums/highlight-chat-outcome-kind.enum';
import type { HighlightCallFailureOutcome } from '../types/highlight-models.types';

export function highlightTransient(
  errorCode: HighlightErrorCode = HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE,
): HighlightModelFailure {
  return { kind: HighlightModelResultKind.TRANSIENT, errorCode };
}

export function highlightRefused(errorCode: HighlightErrorCode): HighlightModelFailure {
  return { kind: HighlightModelResultKind.REFUSED, errorCode };
}

export function highlightInvalidReply(): HighlightModelFailure {
  return {
    kind: HighlightModelResultKind.INVALID_REPLY,
    errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_REPLY_INVALID,
  };
}

export function highlightPausedForCredit(): HighlightModelPaused {
  return { kind: HighlightModelResultKind.PAUSED, reason: HighlightPauseReason.CREDITS };
}

/**
 * A failed platform-paid pick. It never pauses the job: our key, our account, our budget and the
 * provider's outage are nothing the user could fix. Only a refusal asking again cannot change ends
 * the pick (HIGHLIGHT_CHAT_PLATFORM_REFUSALS).
 */
export function highlightPlatformPickFailure(
  outcome: HighlightCallFailureOutcome,
): HighlightModelFailure {
  const code = outcome.kind === HighlightChatOutcomeKind.REJECTED ? outcome.code : null;
  const refusal = code === null ? undefined : HIGHLIGHT_CHAT_PLATFORM_REFUSALS.get(code);
  return refusal === undefined ? highlightTransient() : highlightRefused(refusal);
}

/** The code of a network error that happened before anything was sent. */
export function isHighlightNotSentError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const { cause } = error;
  return (
    typeof cause === 'object' &&
    cause !== null &&
    'code' in cause &&
    typeof cause.code === 'string' &&
    HIGHLIGHT_NOT_SENT_ERROR_CODES.includes(cause.code)
  );
}

/** True when nobody was dialled: the request never left, or chat said it called no provider. */
export function isHighlightNotDialled(outcome: { kind: string; code?: string | null }): boolean {
  return (
    outcome.kind === HighlightChatOutcomeKind.NOT_SENT ||
    (outcome.kind === HighlightChatOutcomeKind.REJECTED &&
      outcome.code === HIGHLIGHT_CHAT_NOT_DIALLED_CODE)
  );
}

/** True when chat's refusal says the provider answered with nothing usable. */
export function isHighlightUnusableCode(code: string | null): boolean {
  return code !== null && HIGHLIGHT_CHAT_UNUSABLE_CODES.includes(code);
}

/** A 4xx, or an upstream refusal, is a call that was never charged. Other statuses are unknown. */
export function highlightStatusOutcome(
  status: number,
  code: string | null,
): HighlightCallFailureOutcome {
  const refused =
    (status >= 400 && status < 500) ||
    code === HIGHLIGHT_CHAT_PROVIDER_EXHAUSTED_CODE ||
    code === HIGHLIGHT_CHAT_NOT_DIALLED_CODE ||
    isHighlightUnusableCode(code);
  return refused
    ? { kind: HighlightChatOutcomeKind.REJECTED, status, code }
    : { kind: HighlightChatOutcomeKind.UNKNOWN };
}

/** What chat's refusal means for the unit. A refused pick is never swapped for another model. */
export function highlightRejectionResult(
  status: number,
  code: string | null,
): HighlightModelFailure | HighlightModelPaused {
  // Read before the status: both are 402s, and a pause would be counted against the user.
  if (code === HIGHLIGHT_CHAT_METER_UNAVAILABLE_CODE) {
    return highlightTransient(HighlightErrorCode.HIGHLIGHT_BILLING_UNAVAILABLE);
  }
  if (code === HIGHLIGHT_CHAT_UNPRICED_CODE) {
    return highlightRefused(HighlightErrorCode.HIGHLIGHT_MODEL_NOT_PRICED);
  }
  if (status === 402 || code?.startsWith(HIGHLIGHT_CHAT_QUOTA_CODE_PREFIX) === true) {
    return highlightPausedForCredit();
  }
  if (code === HIGHLIGHT_CHAT_NOT_PRICED_CODE) {
    return highlightRefused(HighlightErrorCode.HIGHLIGHT_MODEL_NOT_PRICED);
  }
  if (code === HIGHLIGHT_CHAT_NOT_VISION_CODE) {
    return highlightRefused(HighlightErrorCode.HIGHLIGHT_MODEL_NOT_VISION);
  }
  if (status === 403) return highlightRefused(HighlightErrorCode.HIGHLIGHT_MODEL_NOT_ALLOWED);
  return highlightTransient();
}
