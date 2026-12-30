import { asRecord, readCount, readNestedCount } from '@claw/shared-utilities';

import { GROK_PROVIDER } from '../constants/vendor-server-tools.constants';
import type { GrokUsageCounts } from '../types/grok-reasoning-usage.types';

/**
 * The reasoning tokens xAI reported BESIDE the completion count instead of inside it.
 *
 * Settlement treats reasoning as a part of completion, so a part left outside is never charged. The reply's own total
 * decides: only `total = prompt + completion + reasoning` proves it, and then the answer is that number. Anything
 * else (OpenAI's shape, a missing count, another provider) answers 0, so no token is ever counted twice.
 * Gemini is left alone on purpose: its hidden thinking is platform-paid (ADR-267).
 */
export function grokOutsideReasoningTokens(provider: string, counts: GrokUsageCounts): number {
  const { promptTokens, completionTokens, totalTokens, reasoningTokens } = counts;
  if (
    provider !== GROK_PROVIDER ||
    promptTokens === undefined ||
    completionTokens === undefined ||
    reasoningTokens === undefined ||
    reasoningTokens <= 0
  ) {
    return 0;
  }
  return totalTokens === promptTokens + completionTokens + reasoningTokens ? reasoningTokens : 0;
}

/** A buffered reply with that reasoning added to its completion count; the same object when there is none. */
export function withGrokReasoningInCompletion<T extends object>(provider: string, data: T): T {
  const usage = asRecord(asRecord(data)?.['usage']);
  const completionTokens = readCount(usage, 'completion_tokens');
  const outside = grokOutsideReasoningTokens(provider, {
    promptTokens: readCount(usage, 'prompt_tokens'),
    completionTokens,
    totalTokens: readCount(usage, 'total_tokens'),
    reasoningTokens: readNestedCount(usage, 'completion_tokens_details', 'reasoning_tokens'),
  });
  return outside === 0
    ? data
    : { ...data, usage: { ...usage, completion_tokens: (completionTokens ?? 0) + outside } };
}
