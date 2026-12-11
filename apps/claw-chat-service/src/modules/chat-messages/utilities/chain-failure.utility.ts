import { BusinessException } from '../../../common/errors';
import type { AttemptRecord } from '../types/fallback-executor.types';
import {
  extractSafeProviderErrorMessage,
  isProviderErrorResponse,
} from './provider-error-response.utility';
import { carriesUrl } from './provider-http-failure.utility';

// What a caller is told when every candidate of a fallback chain failed.

/**
 * The error a caller should see when every candidate failed.
 *
 * A specific failure is worth keeping: a manual model selection has no
 * fallback, and "request failed with status 401" tells the user exactly what
 * to fix, where a generic chain message would not. What must NOT survive is
 * the vendor's own response body — a credit-exhausted Gemini put raw JSON
 * with a billing URL into the chat transcript as though the assistant had
 * said it. So the original error is preserved unless its message is itself a
 * provider payload, which is precisely the leak.
 *
 * A provider payload is not automatically discarded, though: common
 * OpenAI-compatible envelopes (`{"error":{"message":"..."}}}`, the shape
 * Groq and most other presets use) carry a plain English sentence that is
 * already safe to show — `extractSafeProviderErrorMessage` pulls it out
 * (refusing anything with a URL) and it replaces the generic chain text.
 */
export function buildChainFailureError(lastError: unknown, attempts: AttemptRecord[]): unknown {
  if (lastError === undefined || lastError === null) {
    return new BusinessException(describeChainFailure(attempts, lastError), 'LLM_EXECUTION_FAILED');
  }
  const message = lastError instanceof Error ? lastError.message : String(lastError);
  // A URL anywhere in the message is treated exactly like a provider
  // payload: the chain's own sentence replaces it. Every provider hop now
  // classifies its failure (`toProviderHttpFailure`), so this is the last
  // line, for an error text nobody classified — a truncated body is not
  // parseable JSON, and that is how the OpenRouter key URL got through.
  return isProviderErrorResponse(message) || carriesUrl(message)
    ? new BusinessException(
        describeChainFailure(attempts, lastError, message),
        'LLM_EXECUTION_FAILED',
      )
    : lastError;
}

/**
 * A user-facing summary of an exhausted fallback chain.
 *
 * Names which providers were tried, because "all providers failed" with a
 * one-provider chain and with a six-provider chain are very different
 * situations and the difference is what the operator needs. Vendor text is
 * excluded by default — it is unbounded and has carried billing URLs and
 * account identifiers — except for the one safe sentence
 * `extractSafeProviderErrorMessage` can pull out of a recognized envelope.
 *
 * A single manually-selected model has no fallback chain to describe, so
 * "every available provider failed" reads oddly for it; that case gets its
 * own wording, with the safe provider message appended when there is one.
 */
export function describeChainFailure(
  attempts: AttemptRecord[],
  lastError: unknown,
  rawMessage?: string,
): string {
  const tried = attempts
    .map((attempt) => `${attempt.provider}/${attempt.model}`)
    .filter((label, index, all) => all.indexOf(label) === index);
  const safeMessage = extractSafeProviderErrorMessage(rawMessage);
  if (tried.length === 0) {
    return lastError instanceof BusinessException
      ? lastError.message
      : 'No AI provider could be reached. Please try again shortly.';
  }
  if (tried.length === 1) {
    return safeMessage === undefined
      ? `${tried[0]} failed to respond. Please try again shortly.`
      : `${tried[0]} failed to respond: ${safeMessage}`;
  }
  return `Every available AI provider failed to respond (tried ${tried.join(', ')}). Please try again shortly.`;
}

export function failExecution(lastError: unknown, attempts: AttemptRecord[]): never {
  const finalError = buildChainFailureError(lastError, attempts);
  // Phase 5 — surface the per-attempt log on the error so callers
  // (chat-messages.service / SSE listeners) can render the developer
  // drawer even on full chain exhaustion.
  if (finalError instanceof BusinessException && attempts.length > 0) {
    (finalError as BusinessException & { attempts?: AttemptRecord[] }).attempts = attempts;
  }
  throw finalError;
}
