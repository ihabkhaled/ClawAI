import {
  OPENAI_REASONING_MODEL_PATTERN,
  OPENROUTER_PROVIDER,
} from '../constants/openai-request-shape.constants';

function isOpenAiReasoningModel(model: string): boolean {
  return OPENAI_REASONING_MODEL_PATTERN.test(model.trim().toLowerCase());
}

// These models renamed the output cap; sending the old field is a 400, not a
// silently ignored parameter.
export function modelRequiresMaxCompletionTokens(model: string): boolean {
  return isOpenAiReasoningModel(model);
}

// These models accept only the default temperature. Treated as "rejects
// sampling" rather than "clamp to 1", because sending the default explicitly
// buys nothing and one more field is one more thing to get wrong.
export function modelRejectsCustomTemperature(model: string): boolean {
  return isOpenAiReasoningModel(model);
}

// Chat Completions names the field `reasoning_effort`: OpenAI refuses `reasoning`
// ("Unknown parameter", verified live 2026-12-10), and xAI, DeepSeek and Gemini
// document `reasoning_effort`. Only OpenRouter takes the object.
export function openAiEffortField(
  provider: string,
  effort: string,
): { reasoning_effort: string } | { reasoning: { effort: string } } {
  return provider === OPENROUTER_PROVIDER
    ? { reasoning: { effort } }
    : { reasoning_effort: effort };
}
