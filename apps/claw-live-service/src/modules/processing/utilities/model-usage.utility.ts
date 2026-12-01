import { unreportedOutputTokens } from '@claw/shared-utilities';

import { ollamaUsageSchema, openAiUsageSchema } from '../schemas/processing.schemas';
import type { LiveModelUsage } from '../types/processing.types';

/**
 * The tokens one provider reply states, on either API shape. Gemini counts its hidden thinking only
 * in the total; Ollama's `eval_count` already holds it. Null counts mean "not stated", never 0.
 */
export function liveModelUsage(isOpenAi: boolean, json: unknown): LiveModelUsage {
  if (isOpenAi) {
    const parsed = openAiUsageSchema.safeParse(json);
    return {
      inputTokens: parsed.data?.usage.prompt_tokens ?? null,
      outputTokens: parsed.data?.usage.completion_tokens ?? null,
      unreportedOutputTokens: unreportedOutputTokens(json),
    };
  }
  const parsed = ollamaUsageSchema.safeParse(json);
  return {
    inputTokens: parsed.data?.prompt_eval_count ?? null,
    outputTokens: parsed.data?.eval_count ?? null,
  };
}
