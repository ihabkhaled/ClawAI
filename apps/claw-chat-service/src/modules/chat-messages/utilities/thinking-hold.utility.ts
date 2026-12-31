import type { PaygHold, PaygReserveInput } from '@claw/shared-entitlements';

import {
  GROK_NON_REASONING_MODEL,
  GROK_PROVIDER,
} from '../constants/vendor-server-tools.constants';

/** True when the model's thinking is billed but not bounded by the output limit we send (xAI). */
export function thinkingOutsideLimit(
  call: Pick<PaygReserveInput, 'provider' | 'model' | 'requestedMaxOutputTokens'>,
): boolean {
  return (
    call.provider === GROK_PROVIDER &&
    call.requestedMaxOutputTokens > 0 &&
    !GROK_NON_REASONING_MODEL.test(call.model)
  );
}

/** A hold with thinking room as the caller reads it: the answer it asked for, cut only when the balance cut that. */
export function holdForAnswer(hold: PaygHold, answerTokens: number): PaygHold {
  return {
    ...hold,
    maxOutputTokens: Math.min(hold.maxOutputTokens, answerTokens),
    clamped: hold.maxOutputTokens < answerTokens,
  };
}
