import type { PaygSurface } from '@claw/shared-types';

import {
  INTERNAL_GENERATE_GEMINI_EFFORT_RULES,
  INTERNAL_GENERATE_GEMINI_PROVIDER,
  INTERNAL_GENERATE_LOW_THINKING_SURFACES,
} from '../constants/internal-generate.constants';

/** The `reasoning_effort` one internal call sends, or undefined to send none. */
export function internalGenerateReasoningEffort(call: {
  surface: PaygSurface;
  provider: string;
  model: string;
  thinking?: boolean;
}): string | undefined {
  const isCovered =
    call.thinking !== true &&
    call.provider === INTERNAL_GENERATE_GEMINI_PROVIDER &&
    INTERNAL_GENERATE_LOW_THINKING_SURFACES.includes(call.surface);
  return isCovered
    ? INTERNAL_GENERATE_GEMINI_EFFORT_RULES.find((rule) => rule.pattern.test(call.model))?.effort
    : undefined;
}

/**
 * The tokens an OpenAI-compatible provider counted in `total_tokens` and in neither the prompt nor
 * the completion count. Gemini reports its thinking only there. 0 when the totals add up.
 */
export function unreportedOutputTokens(data: unknown): number {
  if (typeof data !== 'object' || data === null || !('usage' in data)) return 0;
  const { usage } = data;
  if (typeof usage !== 'object' || usage === null) return 0;
  const count = (key: string): number | null => {
    const value: unknown = Reflect.get(usage, key);
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
  };
  const total = count('total_tokens');
  const prompt = count('prompt_tokens');
  const completion = count('completion_tokens');
  return total === null || prompt === null || completion === null
    ? 0
    : Math.max(0, total - prompt - completion);
}
