import { GEMINI_PROVIDER } from '../../../common/constants';
import type { LlmResponse } from '../types/execution.types';

/**
 * A reply with the thinking its provider left out of the completion count added to it, once (ADR-357).
 *
 * `unreportedOutputTokens` is what the provider's total holds beyond prompt and completion, so a provider that
 * already counts reasoning inside completion has none and the reply is returned as it came. The gap is thinking
 * when Gemini reports it (its OpenAI-compatible surface counts thinking nowhere else) or when it equals the
 * reasoning count the provider states (xAI). Any other gap is not proven, stays apart and is not billed.
 *
 * `statedReasoning` is the provider's own count, for a caller whose `reasoningTokens` was cut to the completion.
 */
export function withHiddenThinkingBilled<
  T extends Pick<
    LlmResponse,
    'provider' | 'outputTokens' | 'reasoningTokens' | 'unreportedOutputTokens'
  >,
>(reply: T, statedReasoning: number | undefined = reply.reasoningTokens): T {
  const { unreportedOutputTokens: hidden = 0, ...counted } = reply;
  const isThinking =
    hidden > 0 && (reply.provider === GEMINI_PROVIDER || hidden === statedReasoning);
  return isThinking
    ? ({
        ...counted,
        outputTokens: (reply.outputTokens ?? 0) + hidden,
        reasoningTokens: Math.max(statedReasoning ?? 0, hidden),
      } as T)
    : reply;
}
