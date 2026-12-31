import { GEMINI_PROVIDER } from '../../../common/constants';
import {
  GEMINI_MODEL_ID,
  PERPLEXITY_DEEP_RESEARCH_MODEL,
  PERPLEXITY_PROVIDER,
} from '../constants/hidden-thinking.constants';
import type { ThinkingCounts } from '../types/hidden-thinking.types';

/** The thinking tokens the completion count does not hold, 0 when nothing proves there are any. */
function thinkingBesideCompletion(reply: ThinkingCounts, stated: number): number {
  const gap = reply.unreportedOutputTokens ?? 0;
  if (gap === 0) {
    // Perplexity leaves deep research thinking out of its total too. More than the whole completion cannot be in it.
    const outsideTotal =
      reply.provider === PERPLEXITY_PROVIDER &&
      PERPLEXITY_DEEP_RESEARCH_MODEL.test(reply.model) &&
      stated > (reply.outputTokens ?? 0);
    return outsideTotal ? stated : 0;
  }
  // Google's own report shape: thinking counted in the total and stated nowhere, whichever connector relays it.
  const isGeminiReport =
    reply.provider === GEMINI_PROVIDER || (stated === 0 && GEMINI_MODEL_ID.test(reply.model));
  return isGeminiReport || gap === stated ? gap : 0;
}

/**
 * A reply with the thinking its provider left out of the completion count added to it, once (ADR-357).
 *
 * The rule holds for every provider and reads each reply's own numbers. `unreportedOutputTokens` is what the
 * total holds beyond prompt and completion: none means reasoning is already inside completion and the reply is
 * returned as it came. The gap is thinking when it equals the reasoning count the reply states (xAI, or any other
 * provider), or when it is Gemini's report. Any other gap is not proven, stays apart and is not billed.
 *
 * `statedReasoning` is the provider's own count, for a caller whose `reasoningTokens` was cut to the completion.
 */
export function withHiddenThinkingBilled<T extends ThinkingCounts>(
  reply: T,
  statedReasoning: number | undefined = reply.reasoningTokens,
): T {
  const stated = statedReasoning ?? 0;
  const thinking = thinkingBesideCompletion(reply, stated);
  if (thinking === 0) {
    return reply;
  }
  const { unreportedOutputTokens: _billed, ...counted } = reply;
  return {
    ...counted,
    outputTokens: (reply.outputTokens ?? 0) + thinking,
    reasoningTokens: Math.max(stated, thinking),
  } as T;
}
