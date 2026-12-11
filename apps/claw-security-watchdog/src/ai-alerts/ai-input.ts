import { AI_MODEL_ID_PATTERN, AI_PROVIDERS, type AiProvider } from './ai-alerts.constants';

export function asAiProvider(value: unknown): AiProvider | undefined {
  return AI_PROVIDERS.find((candidate) => candidate === value);
}

/** No whitespace, no `..`, bounded. It is only ever sent in a request body. */
export function isModelId(value: unknown): value is string {
  return typeof value === 'string' && AI_MODEL_ID_PATTERN.test(value) && !value.includes('..');
}
