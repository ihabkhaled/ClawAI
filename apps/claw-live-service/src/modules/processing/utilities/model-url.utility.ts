import { GEMINI_OPENAI_COMPAT_SUFFIX } from '../constants/processing.constants';

function trimTrailingSlashes(url: string): string {
  // A loop, not /\/+$/: that regex is quadratic on a long run of slashes.
  let end = url.length;
  while (end > 0 && url.charAt(end - 1) === '/') {
    end -= 1;
  }
  return url.slice(0, end);
}

/** Gemini's OpenAI-compatible surface lives under `/openai` of the connector's base URL. */
export function openAiCompatBase(baseUrl: string): string {
  const trimmed = trimTrailingSlashes(baseUrl);
  return trimmed.endsWith(GEMINI_OPENAI_COMPAT_SUFFIX)
    ? trimmed
    : `${trimmed}${GEMINI_OPENAI_COMPAT_SUFFIX}`;
}

/** Ollama's native chat API lives under `/api`. */
export function ollamaBase(baseUrl: string): string {
  const trimmed = trimTrailingSlashes(baseUrl);
  return trimmed.endsWith('/api') ? trimmed : `${trimmed}/api`;
}
