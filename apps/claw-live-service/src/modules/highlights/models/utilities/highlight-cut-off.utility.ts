import { HighlightErrorCode } from '@claw/shared-types';

import { HIGHLIGHT_CUT_OFF_RETRY_FACTOR } from '../../contracts/constants/highlight-model-call.constants';
import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import type { HighlightModelFailure } from '../../contracts/types/highlight-model.types';
import { HIGHLIGHT_PICK_FAULT_UNUSABLE } from '../constants/highlight-fallback.constants';
import { HIGHLIGHT_MODEL_MAX_OUTPUT_TOKENS } from '../constants/highlight-models.constants';

/**
 * A reply that could not be read AND used all of its output room was cut off by OUR limit (ADR-305):
 * the billed completion, hidden thinking included, reached the cap the call asked for. That is neither
 * the model's fault nor the user's.
 */
export function isHighlightCutOffReply(
  maxOutputTokens: number,
  billedOutputTokens: number | null,
): boolean {
  return billedOutputTokens !== null && billedOutputTokens >= maxOutputTokens;
}

/** The output room of the one retry of a cut-off reply: larger, never above chat's own ceiling. */
export function highlightCutOffRetryTokens(maxOutputTokens: number): number {
  return Math.min(
    maxOutputTokens * HIGHLIGHT_CUT_OFF_RETRY_FACTOR,
    HIGHLIGHT_MODEL_MAX_OUTPUT_TOKENS,
  );
}

/**
 * The reply was cut off. The first time it is an INVALID_REPLY that carries `cutOff` and no `pickFault`
 * (the pick did nothing wrong), so the caller asks once more with more room. After that retry (`final`)
 * it names the reason, HIGHLIGHT_MODEL_REPLY_CUT_OFF, and may still be replaced by another model
 * (ADR-255), because a model that answers shorter can finish the job.
 */
export function highlightCutOffReply(final: boolean): HighlightModelFailure {
  return {
    kind: HighlightModelResultKind.INVALID_REPLY,
    errorCode: final
      ? HighlightErrorCode.HIGHLIGHT_MODEL_REPLY_CUT_OFF
      : HighlightErrorCode.HIGHLIGHT_MODEL_REPLY_INVALID,
    cutOff: true,
    ...(final ? { pickFault: HIGHLIGHT_PICK_FAULT_UNUSABLE } : {}),
  };
}
