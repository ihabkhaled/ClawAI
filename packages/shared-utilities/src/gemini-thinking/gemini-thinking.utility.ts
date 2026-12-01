import { GEMINI_THINKING_CONNECTOR, GEMINI_THINKING_RULES } from './gemini-thinking.constants';
import type { GeminiThinkingSetting } from './gemini-thinking.types';

/** What one call to this model on this connector sends, so thinking does not cut its answer off. */
export function geminiThinkingSetting(connector: string, model: string): GeminiThinkingSetting {
  const rule =
    connector === GEMINI_THINKING_CONNECTOR
      ? GEMINI_THINKING_RULES.find((candidate) => candidate.pattern.test(model))
      : undefined;
  return rule === undefined
    ? { extraOutputTokens: 0 }
    : { reasoningEffort: rule.effort, extraOutputTokens: rule.extraOutputTokens };
}

/**
 * The tokens an OpenAI-compatible provider counted in `total_tokens` and in neither the prompt nor
 * the completion count. Gemini reports its thinking only there, and bills it as output. 0 when the
 * totals add up (a provider that already counts reasoning inside completion), so adding this to the
 * completion count never counts a token twice.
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
