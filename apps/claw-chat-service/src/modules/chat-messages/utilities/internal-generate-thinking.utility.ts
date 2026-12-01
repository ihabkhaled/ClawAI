import type { PaygSurface } from '@claw/shared-types';
import { geminiThinkingSetting, type GeminiThinkingSetting } from '@claw/shared-utilities';

import { HARD_MAX_OUTPUT_TOKENS } from '../constants/execution-fast-path.constants';
import { INTERNAL_GENERATE_LOW_THINKING_SURFACES } from '../constants/internal-generate.constants';
import type {
  InternalGenerateReply,
  PreparedInternalGenerate,
} from '../types/internal-generate.types';

/**
 * The thinking setting of one internal call, from the table chat and live-service share
 * (`geminiThinkingSetting`). Nothing for a call that asks to think or for another surface.
 */
export function internalGenerateThinking(call: {
  surface: PaygSurface;
  provider: string;
  model: string;
  thinking?: boolean;
}): GeminiThinkingSetting {
  const isCovered =
    call.thinking !== true && INTERNAL_GENERATE_LOW_THINKING_SURFACES.includes(call.surface);
  return isCovered ? geminiThinkingSetting(call.provider, call.model) : { extraOutputTokens: 0 };
}

/**
 * The `max_tokens` sent to the provider: the held answer budget, plus the room a model needs that
 * cannot turn thinking off. The hold and the charge stay on the answer budget (auth never charges
 * more than the hold, and hidden thinking is not in the reported completion). An answer cut to fit
 * the user's balance gets no room: the balance is what cut it.
 */
export function internalGenerateMaxTokensWithRoom(
  prepared: Pick<PreparedInternalGenerate, 'cappedMaxTokens' | 'thinkingRoomTokens' | 'hold'>,
): number {
  return prepared.hold.clamped
    ? prepared.cappedMaxTokens
    : Math.min(prepared.cappedMaxTokens + prepared.thinkingRoomTokens, HARD_MAX_OUTPUT_TOKENS);
}

/**
 * The reply as it is billed and counted. The thinking room raises `max_tokens`, so a visible answer
 * could run past the answer budget: the user is billed and metered for the budget at most, and the
 * rest joins the unreported tokens, which a caller that pays the provider counts. Unchanged for
 * every model with no room.
 */
export function internalGenerateWithinAnswerBudget(
  reply: InternalGenerateReply,
  prepared: Pick<PreparedInternalGenerate, 'cappedMaxTokens' | 'thinkingRoomTokens'>,
): InternalGenerateReply {
  const excess = (reply.outputTokens ?? 0) - prepared.cappedMaxTokens;
  return prepared.thinkingRoomTokens === 0 || excess <= 0
    ? reply
    : {
        ...reply,
        outputTokens: prepared.cappedMaxTokens,
        unreportedOutputTokens: (reply.unreportedOutputTokens ?? 0) + excess,
      };
}
