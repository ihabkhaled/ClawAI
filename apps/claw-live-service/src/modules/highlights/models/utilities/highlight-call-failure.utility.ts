import { HighlightErrorCode, HighlightPauseReason } from '@claw/shared-types';

import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import type {
  HighlightModelFailure,
  HighlightModelPaused,
} from '../../contracts/types/highlight-model.types';
import {
  HIGHLIGHT_CHAT_NOT_PRICED_CODE,
  HIGHLIGHT_CHAT_NOT_VISION_CODE,
  HIGHLIGHT_CHAT_PROVIDER_EXHAUSTED_CODE,
  HIGHLIGHT_CHAT_QUOTA_CODE_PREFIX,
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

/** A 4xx, or an upstream refusal, is a call that was never charged. Other statuses are unknown. */
export function highlightStatusOutcome(
  status: number,
  code: string | null,
): HighlightCallFailureOutcome {
  const refused =
    (status >= 400 && status < 500) || code === HIGHLIGHT_CHAT_PROVIDER_EXHAUSTED_CODE;
  return refused
    ? { kind: HighlightChatOutcomeKind.REJECTED, status, code }
    : { kind: HighlightChatOutcomeKind.UNKNOWN };
}

/** What chat's refusal means for the unit. A refused pick is never swapped for another model. */
export function highlightRejectionResult(
  status: number,
  code: string | null,
): HighlightModelFailure | HighlightModelPaused {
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
