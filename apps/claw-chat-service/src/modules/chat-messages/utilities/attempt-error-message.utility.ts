import type { CandidateCallbackResult } from '../types/fallback-executor.types';

/** Why an attempt did not answer: a failure's own message, a re-route's reason, or nothing for a success. */
export function attemptErrorMessage(outcome: CandidateCallbackResult<unknown>): string | null {
  if (outcome.status === 'FAILURE') {
    return outcome.errorMessage ?? (outcome.error as Error | undefined)?.message ?? null;
  }
  return outcome.status === 'RE_ROUTE' ? (outcome.errorMessage ?? null) : null;
}
