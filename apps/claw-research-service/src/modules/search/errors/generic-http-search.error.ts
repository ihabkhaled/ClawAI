import { GENERIC_RETRYABLE_REPORTED_STATUS } from '../constants/generic-http.constants';
import {
  SEARCH_PAYMENT_REQUIRED_STATUS,
  SEARCH_TOO_MANY_REQUESTS_STATUS,
} from '../../../common/constants/search.constants';

export enum GenericHttpFailure {
  OUT_OF_CREDIT = 'OUT_OF_CREDIT',
  RATE_LIMITED = 'RATE_LIMITED',
  RETRYABLE = 'RETRYABLE',
  HTTP_ERROR = 'HTTP_ERROR',
  BLOCKED = 'BLOCKED',
  UNREADABLE = 'UNREADABLE',
  UNREACHABLE = 'UNREACHABLE',
}

/**
 * What a GENERIC_HTTP search failed with. The message is a fixed sentence and never holds the URL, a
 * header, a query string or any of the provider's reply, so it is safe to log and to store. The status
 * in the message is the one the search execution already acts on (`classifySearchError`,
 * `breakerCooldownOf`): 402 opens a long cool-down, 429 a short one, 5xx marks the provider unavailable.
 */
export class GenericHttpSearchError extends Error {
  constructor(
    readonly failure: GenericHttpFailure,
    message: string,
    /** The status the provider answered with, when it answered. */
    readonly httpStatus: number | null = null,
  ) {
    super(message);
  }
}

/** The status each class is reported as: the one the search execution already acts on. */
function reportedStatusOf(failure: GenericHttpFailure): number {
  switch (failure) {
    case GenericHttpFailure.OUT_OF_CREDIT:
      return SEARCH_PAYMENT_REQUIRED_STATUS;
    case GenericHttpFailure.RATE_LIMITED:
      return SEARCH_TOO_MANY_REQUESTS_STATUS;
    default:
      return GENERIC_RETRYABLE_REPORTED_STATUS;
  }
}

/** The error for a provider status the mapping classed as out of credit, rate limited or retryable. */
export function genericStatusError(
  failure:
    | GenericHttpFailure.OUT_OF_CREDIT
    | GenericHttpFailure.RATE_LIMITED
    | GenericHttpFailure.RETRYABLE,
  status: number,
): GenericHttpSearchError {
  const reported = reportedStatusOf(failure);
  return new GenericHttpSearchError(
    failure,
    `Custom provider search failed: HTTP ${String(reported)}`,
    status,
  );
}
