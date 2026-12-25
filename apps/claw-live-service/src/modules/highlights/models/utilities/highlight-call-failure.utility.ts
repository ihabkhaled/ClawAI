import { BillingErrorCode, HighlightErrorCode, HighlightPauseReason } from '@claw/shared-types';

import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import type {
  HighlightModelFailure,
  HighlightModelPaused,
} from '../../contracts/types/highlight-model.types';
import {
  HIGHLIGHT_CHAT_PICK_FAULT_CODES,
  HIGHLIGHT_PICK_FAULT_UNUSABLE,
} from '../constants/highlight-fallback.constants';
import {
  HIGHLIGHT_CHAT_METER_UNAVAILABLE_CODE,
  HIGHLIGHT_CHAT_NOT_DIALLED_CODE,
  HIGHLIGHT_CHAT_NOT_PRICED_CODE,
  HIGHLIGHT_CHAT_NOT_VISION_CODE,
  HIGHLIGHT_CHAT_PLAN_CALL_LIMIT_CODE,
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

/** True when chat's code says the pick itself failed (provider, model or an unusable reply). */
export function isHighlightPickFaultCode(code: string | null | undefined): boolean {
  return code !== null && code !== undefined && HIGHLIGHT_CHAT_PICK_FAULT_CODES.includes(code);
}

/** A failure that says the PICK failed, so the gateway may replace it (ADR-255). */
export function withHighlightPickFault(
  failure: HighlightModelFailure,
  code: string | null | undefined,
): HighlightModelFailure {
  return typeof code === 'string' && code.length > 0 ? { ...failure, pickFault: code } : failure;
}

/** The reply of a picked model could not be used, also after the repair: the pick failed. */
export function highlightPickInvalidReply(): HighlightModelFailure {
  return withHighlightPickFault(highlightInvalidReply(), HIGHLIGHT_PICK_FAULT_UNUSABLE);
}

/** What chat said when it gave no status that decides anything: the code, when it gave one. */
export function highlightOutcomeCode(outcome: HighlightCallFailureOutcome): string | null {
  if (outcome.kind === HighlightChatOutcomeKind.REJECTED) return outcome.code;
  return outcome.kind === HighlightChatOutcomeKind.UNKNOWN ? (outcome.code ?? null) : null;
}

export function highlightPausedForCredit(): HighlightModelPaused {
  return { kind: HighlightModelResultKind.PAUSED, reason: HighlightPauseReason.CREDITS };
}

/** The user's token allowance has no room for the call (ADR-257): nothing is lost, resume later. */
export function highlightPausedForTokens(): HighlightModelPaused {
  return { kind: HighlightModelResultKind.PAUSED, reason: HighlightPauseReason.TOKENS };
}

/**
 * A failed platform-paid pick. It never pauses the job: our key, our account, our budget and the
 * provider's outage are nothing the user could fix. Only a refusal asking again cannot change ends
 * the pick (HIGHLIGHT_CHAT_PLATFORM_REFUSALS).
 */
export function highlightPlatformPickFailure(
  outcome: HighlightCallFailureOutcome,
): HighlightModelFailure {
  const code = highlightOutcomeCode(outcome);
  const refusal = code === null ? undefined : HIGHLIGHT_CHAT_PLATFORM_REFUSALS.get(code);
  const failure = refusal === undefined ? highlightTransient() : highlightRefused(refusal);
  return isHighlightPickFaultCode(code) ? withHighlightPickFault(failure, code) : failure;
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
  if (refused) return { kind: HighlightChatOutcomeKind.REJECTED, status, code };
  // The code stays on an unknown outcome: it says whether the pick or something else failed.
  return code === null
    ? { kind: HighlightChatOutcomeKind.UNKNOWN }
    : { kind: HighlightChatOutcomeKind.UNKNOWN, code };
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
  // A plan limit (a token window, or the month's usage) is not the wallet: its own reason (ADR-257).
  if (
    code === BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED ||
    code?.startsWith(HIGHLIGHT_CHAT_QUOTA_CODE_PREFIX) === true
  ) {
    return highlightPausedForTokens();
  }
  if (code === HIGHLIGHT_CHAT_PLAN_CALL_LIMIT_CODE) {
    return highlightRefused(HighlightErrorCode.HIGHLIGHT_MODEL_NOT_ALLOWED);
  }
  if (status === 402) return highlightPausedForCredit();
  if (code === HIGHLIGHT_CHAT_NOT_PRICED_CODE) {
    return highlightRefused(HighlightErrorCode.HIGHLIGHT_MODEL_NOT_PRICED);
  }
  if (code === HIGHLIGHT_CHAT_NOT_VISION_CODE) {
    return highlightRefused(HighlightErrorCode.HIGHLIGHT_MODEL_NOT_VISION);
  }
  if (status === 403) return highlightRefused(HighlightErrorCode.HIGHLIGHT_MODEL_NOT_ALLOWED);
  return isHighlightPickFaultCode(code)
    ? withHighlightPickFault(highlightTransient(), code)
    : highlightTransient();
}

/** An answer with no status of its own (a 5xx, a timeout): the pick's fault only when chat said so. */
export function highlightUnknownResult(
  outcome: HighlightCallFailureOutcome,
): HighlightModelFailure {
  const code = highlightOutcomeCode(outcome);
  return isHighlightPickFaultCode(code)
    ? withHighlightPickFault(highlightTransient(), code)
    : highlightTransient();
}
