import {
  BusinessException,
  ProviderCreditExhaustedException,
  ProviderFunctionToolsRejectedException,
  ProviderModelUnavailableException,
  ProviderOutputLimitException,
  ProviderRateLimitedException,
  ProviderRequestTooLargeException,
  ProviderUnsupportedParameterException,
  ProviderVendorToolRejectedException,
} from '../../../common/errors';
import {
  RETRYABLE_SAMPLING_PARAMETERS,
  SAMPLING_PARAMETER_CANONICAL_NAMES,
  SAMPLING_PARAMETER_NAME_PATTERN,
  SAMPLING_PARAMETER_REJECTION_PATTERN,
  SAMPLING_PARAMETER_REJECTION_STATUSES,
} from '../constants/sampling-parameter.constants';
import { OUTPUT_BOUNDS_SAFETY_MARGIN } from '../constants/output-token-bounds.constants';
import {
  DATABASE_FAILURE_MESSAGE,
  DATABASE_FAILURE_PATTERN,
  PROVIDER_ACCOUNT_EXHAUSTED_PATTERN,
  PROVIDER_AFFORDABLE_TOKENS_PATTERN,
  PROVIDER_CONTEXT_OVERRUN_PATTERN,
  PROVIDER_CREDIT_MIN_OUTPUT_TOKENS,
  PROVIDER_CREDIT_SAFETY_DENOMINATOR,
  PROVIDER_CREDIT_SAFETY_NUMERATOR,
  PROVIDER_OUTPUT_LIMIT_EXCLUSIVE_PATTERN,
  PROVIDER_OUTPUT_LIMIT_MIN_RETRY_TOKENS,
  PROVIDER_OUTPUT_LIMIT_PATTERNS,
  PROVIDER_OUTPUT_LIMIT_SUBJECT_PATTERN,
  PROVIDER_RATE_LIMIT_BACKOFF_MS,
  PROVIDER_RATE_LIMIT_PATTERN,
  PROVIDER_REQUEST_CREDIT_PATTERN,
  PROVIDER_REQUEST_TOO_LARGE_PATTERN,
  PROVIDER_REQUEST_TOO_LARGE_STATUS,
  PROVIDER_TEXT_MAX_CHARS,
  PROVIDER_TEXT_URL_PATTERN,
  PROVIDER_TEXT_URL_REPLACEMENT,
  TRANSPORT_FAILURE_PATTERN,
} from '../constants/provider-credit.constants';
import {
  PROVIDER_MODEL_UNAVAILABLE_PATTERN,
  PROVIDER_MODEL_UNAVAILABLE_STATUSES,
} from '../constants/provider-model-unavailable.constants';
import {
  FUNCTION_TOOLS_REJECTION_PATTERNS,
  FUNCTION_TOOLS_REJECTION_STATUSES,
} from '../constants/function-tools-rejection.constants';
import {
  VENDOR_TOOL_REJECTION_PATTERN,
  VENDOR_TOOL_REJECTION_STATUSES,
} from '../constants/vendor-tool-rejection.constants';
import { type ProviderHttpFailureInput } from '../types/provider-http-failure.types';
import { type ProviderRetryPlan } from '../types/provider-retry.types';

/**
 * The one place a provider's non-2xx response becomes an error chat-service
 * throws. Every provider hop — buffered, streaming, the tool loop and
 * `generateOnce` — goes through here, so there is one rule for what a user can
 * ever read of a provider's own text.
 *
 * Production, 2026-09-25: OpenRouter answered 402 with a sentence ending in a
 * key-management URL containing the key hash. The streaming hop threw the raw
 * body truncated to 300 chars; truncation broke the JSON, so the chain's
 * envelope guard did not recognise it, and the whole thing was stored as the
 * assistant's reply. The buffered hop threw the nested `error.message`, URL
 * and all. Both now end here.
 */

function bodyText(body: unknown): string {
  if (typeof body === 'string') {
    return body;
  }
  if (body === undefined || body === null) {
    return '';
  }
  try {
    return JSON.stringify(body);
  } catch {
    return '';
  }
}

function parseBody(body: unknown): unknown {
  if (typeof body !== 'string') {
    return body;
  }
  try {
    return JSON.parse(body) as unknown;
  } catch {
    return undefined;
  }
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

/** `message`, `error` (string) or `error.message` — the shapes providers use. */
function providerSentence(body: unknown): string | undefined {
  const parsed = parseBody(body);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return undefined;
  }
  const record = parsed as Record<string, unknown>;
  const error = record['error'];
  const nested =
    typeof error === 'object' && error !== null && !Array.isArray(error)
      ? nonEmptyString((error as Record<string, unknown>)['message'])
      : undefined;
  return nonEmptyString(record['message']) ?? nonEmptyString(error) ?? nested;
}

/** True when the text contains anything URL-shaped. */
export function carriesUrl(text: string): boolean {
  PROVIDER_TEXT_URL_PATTERN.lastIndex = 0;
  const found = PROVIDER_TEXT_URL_PATTERN.test(text);
  PROVIDER_TEXT_URL_PATTERN.lastIndex = 0;
  return found;
}

/** The token ceiling a provider said it would accept ("can only afford N"). */
export function parseAffordableOutputTokens(text: string | undefined): number | undefined {
  if (text === undefined) {
    return undefined;
  }
  const match = PROVIDER_AFFORDABLE_TOKENS_PATTERN.exec(text);
  const digits = match?.[1]?.replaceAll(',', '');
  if (digits === undefined || digits.length === 0) {
    return undefined;
  }
  const value = Number.parseInt(digits, 10);
  return Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

/**
 * The single reactive retry's output ceiling: 90% of the provider's stated
 * ceiling, or `undefined` when there is nothing worth retrying — no stated
 * ceiling, not a credit error, or an answer too small to be useful.
 */
export function creditRetryCeiling(error: unknown): number | undefined {
  if (!(error instanceof ProviderCreditExhaustedException)) {
    return undefined;
  }
  const affordable = error.affordableOutputTokens;
  if (affordable === undefined) {
    return undefined;
  }
  const ceiling = Math.floor(
    (affordable * PROVIDER_CREDIT_SAFETY_NUMERATOR) / PROVIDER_CREDIT_SAFETY_DENOMINATOR,
  );
  return ceiling >= PROVIDER_CREDIT_MIN_OUTPUT_TOKENS ? ceiling : undefined;
}

/** True when the error says the provider ACCOUNT is out of credit (trips the breaker). */
export function isAccountExhaustion(error: unknown): boolean {
  return error instanceof ProviderCreditExhaustedException && error.accountExhausted;
}

/**
 * The chokepoint's one retry for a recoverable refusal, or undefined when a
 * retry cannot help (ADR-124, ADR-125).
 */
export function providerRetryPlan(error: unknown): ProviderRetryPlan | undefined {
  const creditCeiling = creditRetryCeiling(error);
  if (creditCeiling !== undefined) {
    return { reason: 'refused for provider-key credit', ceiling: creditCeiling };
  }
  if (error instanceof ProviderOutputLimitException) {
    if (error.maxOutputTokens < PROVIDER_OUTPUT_LIMIT_MIN_RETRY_TOKENS) {
      return undefined;
    }
    // A window overrun depends on this prompt's size, so it is retried but never
    // remembered as the model's fixed output ceiling.
    return error.promptDependent
      ? { reason: 'refused the requested output length', ceiling: error.maxOutputTokens }
      : {
          reason: 'refused the requested output length',
          ceiling: error.maxOutputTokens,
          learnedMaxOutputTokens: error.maxOutputTokens,
        };
  }
  if (
    error instanceof ProviderUnsupportedParameterException &&
    RETRYABLE_SAMPLING_PARAMETERS.includes(error.parameter)
  ) {
    return {
      reason: `rejected the ${error.parameter} parameter`,
      dropSamplingParameter: error.parameter,
    };
  }
  // The answer must not be lost to a tool the provider refused: resend once without any vendor tool.
  if (error instanceof ProviderVendorToolRejectedException) {
    return { reason: 'refused a vendor tool', dropVendorTools: true };
  }
  return error instanceof ProviderRateLimitedException
    ? { reason: 'rate-limited upstream', delayMs: PROVIDER_RATE_LIMIT_BACKOFF_MS }
    : undefined;
}

/**
 * The sampling parameter a provider refused for this model, canonically named
 * (`temperature`, `top_p`, ...), or undefined when the response is not such a
 * refusal. Only a 400/422 whose text both names the parameter and says it is
 * deprecated / unsupported / not allowed counts — any other 400 is left alone.
 */
export function parseRejectedSamplingParameter(status: number, text: string): string | undefined {
  if (
    !SAMPLING_PARAMETER_REJECTION_STATUSES.includes(status) ||
    !SAMPLING_PARAMETER_REJECTION_PATTERN.test(text)
  ) {
    return undefined;
  }
  const named = SAMPLING_PARAMETER_NAME_PATTERN.exec(text)?.[1];
  if (named === undefined) {
    return undefined;
  }
  const compact = named.toLowerCase().replaceAll(/[_ ]/gu, '');
  return SAMPLING_PARAMETER_CANONICAL_NAMES.get(compact);
}

/** Provider text safe for a log line: every URL replaced, length bounded. */
export function redactProviderText(body: unknown): string {
  const redacted = bodyText(body).replace(PROVIDER_TEXT_URL_PATTERN, PROVIDER_TEXT_URL_REPLACEMENT);
  return redacted.length > PROVIDER_TEXT_MAX_CHARS
    ? `${redacted.slice(0, PROVIDER_TEXT_MAX_CHARS - 3)}...`
    : redacted;
}

/**
 * The last guard before an error string is stored or shown: anything carrying
 * a URL is replaced whole. Redacting in place would still show a user a
 * provider's billing sentence; the fallback is a sentence we wrote.
 */
export function sanitizeUserFacingErrorMessage(message: string, fallback: string): string {
  // Our own database refusing a write is not the provider's fault and its text names tables.
  if (DATABASE_FAILURE_PATTERN.test(message)) return DATABASE_FAILURE_MESSAGE;
  const trimmed = message.trimStart();
  return carriesUrl(message) ||
    TRANSPORT_FAILURE_PATTERN.test(message) ||
    trimmed.startsWith('{') ||
    trimmed.startsWith('[')
    ? fallback
    : message;
}

/**
 * The text a lane/turn may store and show for a thrown error: our own
 * sentence, never a provider's JSON body or a URL (ADR-125 — compare and
 * consensus lanes stored `Error: {"error":...}` verbatim).
 */
export function userFacingErrorText(error: unknown, fallback: string): string {
  return error instanceof Error
    ? sanitizeUserFacingErrorMessage(error.message, fallback)
    : fallback;
}

function parsePositiveInteger(digits: string | undefined): number | undefined {
  const cleaned = digits?.replaceAll(',', '');
  if (cleaned === undefined || cleaned.length === 0) {
    return undefined;
  }
  const value = Number.parseInt(cleaned, 10);
  return Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

/**
 * The model's real output ceiling, stated in a provider's refusal of the
 * requested `max_tokens` (ADR-125). `undefined` unless the text is about the
 * output cap — a too-long PROMPT ("maximum context length") never matches.
 */
export function parseProviderOutputLimit(text: string): number | undefined {
  if (!PROVIDER_OUTPUT_LIMIT_SUBJECT_PATTERN.test(text)) {
    return undefined;
  }
  const exclusive = parsePositiveInteger(PROVIDER_OUTPUT_LIMIT_EXCLUSIVE_PATTERN.exec(text)?.[1]);
  if (exclusive !== undefined) {
    return exclusive > 1 ? exclusive - 1 : undefined;
  }
  for (const pattern of PROVIDER_OUTPUT_LIMIT_PATTERNS) {
    const value = parsePositiveInteger(pattern.exec(text)?.[1]);
    if (value !== undefined) {
      return value;
    }
  }
  return undefined;
}

/**
 * The output room left when a request's own completion cap pushed it over the
 * model's shared window ("maximum context length is 8192 tokens ... (433 in the
 * messages, 16384 in the completion)"): window - prompt - safety margin. Only
 * that form matches. A prompt that alone overflows reports no completion share,
 * and one that leaves no useful room is not worth a retry, so both stay unmatched.
 */
export function parseContextOverrunOutputRoom(text: string): number | undefined {
  const match = PROVIDER_CONTEXT_OVERRUN_PATTERN.exec(text);
  const window = parsePositiveInteger(match?.[1]);
  const prompt = parsePositiveInteger(match?.[2]);
  const completion = parsePositiveInteger(match?.[3]);
  if (window === undefined || prompt === undefined || completion === undefined) {
    return undefined;
  }
  const room = window - prompt - OUTPUT_BOUNDS_SAFETY_MARGIN;
  return room >= PROVIDER_OUTPUT_LIMIT_MIN_RETRY_TOKENS ? room : undefined;
}

/**
 * Order matters: credit first (OpenRouter's credit sentence also says
 * "fewer max_tokens"), then the output cap, then a retired model (ADR-151),
 * then a rate limit (Gemini's
 * quota sentence links a "rate-limits" page, so it must already be credit).
 */
function classifyKnownFailure(
  input: ProviderHttpFailureInput,
  text: string,
): BusinessException | undefined {
  if (PROVIDER_ACCOUNT_EXHAUSTED_PATTERN.test(text)) {
    return new ProviderCreditExhaustedException(undefined, true);
  }
  if (input.status === 402 || PROVIDER_REQUEST_CREDIT_PATTERN.test(text)) {
    return new ProviderCreditExhaustedException(parseAffordableOutputTokens(text));
  }
  const outputLimit = parseProviderOutputLimit(text);
  if (outputLimit !== undefined) {
    return new ProviderOutputLimitException(outputLimit, input.failureCode);
  }
  const overrunRoom = parseContextOverrunOutputRoom(text);
  if (overrunRoom !== undefined) {
    return new ProviderOutputLimitException(overrunRoom, input.failureCode, true);
  }
  if (
    PROVIDER_MODEL_UNAVAILABLE_STATUSES.includes(input.status) &&
    PROVIDER_MODEL_UNAVAILABLE_PATTERN.test(text)
  ) {
    return new ProviderModelUnavailableException();
  }
  const tooLarge = parseRequestTooLarge(input.status, text);
  if (tooLarge !== undefined) {
    return tooLarge;
  }
  return input.status === 429 || PROVIDER_RATE_LIMIT_PATTERN.test(text)
    ? new ProviderRateLimitedException(input.failureCode)
    : undefined;
}

/** A 413 that states its allowance and what was sent; any other 413 stays a generic failure. */
function parseRequestTooLarge(
  status: number,
  text: string,
): ProviderRequestTooLargeException | undefined {
  if (status !== PROVIDER_REQUEST_TOO_LARGE_STATUS) {
    return undefined;
  }
  const match = PROVIDER_REQUEST_TOO_LARGE_PATTERN.exec(text);
  const limit = parsePositiveInteger(match?.[1]);
  const requested = parsePositiveInteger(match?.[2]);
  return limit === undefined || requested === undefined
    ? undefined
    : new ProviderRequestTooLargeException(limit, requested);
}

export function toProviderHttpFailure(input: ProviderHttpFailureInput): BusinessException {
  const text = bodyText(input.body);
  const known = classifyKnownFailure(input, text);
  if (known !== undefined) {
    return known;
  }
  const sentence = providerSentence(input.body);
  const safe =
    sentence === undefined || carriesUrl(sentence) || sentence.length > PROVIDER_TEXT_MAX_CHARS
      ? input.fallbackMessage
      : sentence;
  const rejectedParameter = parseRejectedSamplingParameter(input.status, text);
  if (
    rejectedParameter === undefined &&
    VENDOR_TOOL_REJECTION_STATUSES.includes(input.status) &&
    VENDOR_TOOL_REJECTION_PATTERN.test(text)
  ) {
    return new ProviderVendorToolRejectedException(safe, input.failureCode);
  }
  // After the vendor's own tools: a sentence naming web search is about that tool, not about ours.
  if (
    rejectedParameter === undefined &&
    FUNCTION_TOOLS_REJECTION_STATUSES.includes(input.status) &&
    FUNCTION_TOOLS_REJECTION_PATTERNS.some((pattern) => pattern.test(text))
  ) {
    return Object.assign(new ProviderFunctionToolsRejectedException(safe, input.failureCode), {
      upstreamStatus: input.status,
    });
  }
  // The upstream HTTP status rides along (`upstreamStatus`) so the picked-model
  // fallback can tell a provider-wide outage (5xx) from a model-level refusal.
  return rejectedParameter === undefined
    ? Object.assign(new BusinessException(safe, input.failureCode), {
        upstreamStatus: input.status,
        // Redacted; never shown. It lets a refused effort level be told from shapes with no readable message.
        upstreamDetail: redactProviderText(input.body),
      })
    : new ProviderUnsupportedParameterException(rejectedParameter, safe, input.failureCode);
}
