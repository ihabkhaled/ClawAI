import {
  FAILURE_HTTP_STATUS_PATTERN,
  FAILURE_SENTENCE_HTTP_PREFIX,
  FAILURE_SENTENCE_RULES,
  FAILURE_SENTENCE_UNREADABLE,
  FIXED_REASON_ERROR_CODES,
} from '../constants/failure-sentence.constants';
import { BusinessException } from '../errors/business.exception';

/**
 * The raw reason, for LOGS only. A `BusinessException` extends `HttpException`, whose `.message` is
 * the generic string "Business Exception": the reason travels in `details.message`, or failing that
 * in the error code.
 */
export function describeErrorForLog(error: unknown): string {
  if (error instanceof BusinessException) {
    const reason = error.details?.['message'];
    return typeof reason === 'string' && reason.length > 0 ? reason : error.code;
  }
  return error instanceof Error ? error.message : 'Unknown error';
}

/**
 * For a LOG line about a call that carried a credential: the error's name and a fixed sentence, never its own text.
 * A driver error can quote the request: an invalid header value names the key, a bad URL names its query.
 */
export function describeSecretBearingFailureForLog(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${describeFetchFailure(error)}` : 'Unknown error';
}

/** A raw error text as one of the fixed, host-free sentences. A sentence maps to itself. */
export function failureSentenceOf(raw: string): string {
  const status = FAILURE_HTTP_STATUS_PATTERN.exec(raw)?.[1];
  if (status !== undefined) {
    return `${FAILURE_SENTENCE_HTTP_PREFIX}${status}.`;
  }
  const rule = FAILURE_SENTENCE_RULES.find(([pattern]) => pattern.test(raw));
  return rule?.[1] ?? FAILURE_SENTENCE_UNREADABLE;
}

/**
 * Why a page or a step failed, in words a person (and the answering model) can act on. Everything
 * that is stored or returned goes through here: never the raw error text.
 */
export function describeFetchFailure(error: unknown): string {
  if (error instanceof BusinessException) {
    const reason = error.details?.['message'];
    if (typeof reason !== 'string' || reason.length === 0) {
      return error.code;
    }
    return FIXED_REASON_ERROR_CODES.has(error.code) ? reason : failureSentenceOf(reason);
  }
  return failureSentenceOf(error instanceof Error ? `${error.name} ${error.message}` : '');
}
