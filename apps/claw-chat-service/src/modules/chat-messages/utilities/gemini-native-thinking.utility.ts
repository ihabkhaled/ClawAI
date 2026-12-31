import {
  GEMINI_BUDGET_MODEL_PATTERN,
  GEMINI_THINKING_BUDGET_BY_EFFORT,
} from '../constants/gemini-native-thinking.constants';
import type { GeminiThinkingConfig } from '../types/gemini.types';

/** The turn's effort word as Gemini's native `thinkingConfig`; nothing when no level was resolved. */
export function geminiNativeThinkingConfig(
  model: string,
  level: string | undefined,
): GeminiThinkingConfig | undefined {
  if (level === undefined) {
    return undefined;
  }
  if (GEMINI_BUDGET_MODEL_PATTERN.test(model)) {
    const thinkingBudget = GEMINI_THINKING_BUDGET_BY_EFFORT.get(level);
    return thinkingBudget === undefined ? undefined : { thinkingBudget };
  }
  // Native has no `none`; `minimal` is its lowest level word.
  return { thinkingLevel: level === 'none' ? 'minimal' : level };
}
