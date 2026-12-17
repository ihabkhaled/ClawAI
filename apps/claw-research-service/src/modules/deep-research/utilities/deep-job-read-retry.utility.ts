import { DEEP_JOB_HARD_READ_RETRIES } from '../constants/deep-discovery.constants';
import { DeepJobReadFailure } from '../enums/deep-job-read-failure.enum';
import {
  isBlockedFailure,
  isTransientFailure,
  readFailureOf,
  readResultOf,
} from './deep-job-read-outcome.utility';
import type { FetchResult } from '../../fetch/types/fetch.types';
import type { DeepJobReadOutcome } from '../types/deep-discovery.types';

export type RetryingRead = {
  fetch: () => Promise<FetchResult>;
  /** Retries after the first try; never above the code ceiling of 2. */
  retries: number;
  /** Wait before the first retry; the second waits twice as long. */
  backoffMs: number;
  sleep: (ms: number) => Promise<void>;
};

/**
 * One candidate, read through the caller's fetch (which is always `FetchService`). A passing failure (timeout, busy
 * site, 5xx) is tried again after a growing wait, at most twice; a robots or domain-policy refusal is never
 * retried and counts as blocked; a thin page, a 404 or an allowance refusal is final at once.
 */
export async function readCandidate(id: string, read: RetryingRead): Promise<DeepJobReadOutcome> {
  const retries = Math.min(read.retries, DEEP_JOB_HARD_READ_RETRIES);
  let failure: DeepJobReadFailure = DeepJobReadFailure.OTHER;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (attempt > 0) {
      await read.sleep(read.backoffMs * 2 ** (attempt - 1));
    }
    try {
      const page = readResultOf(await read.fetch());
      return page !== null
        ? { kind: 'READ', id, page }
        : { kind: 'FAILED', id, failure: DeepJobReadFailure.THIN, attempts: attempt + 1 };
    } catch (error) {
      failure = readFailureOf(error);
      if (isBlockedFailure(failure)) {
        return { kind: 'BLOCKED', id, failure };
      }
      if (!isTransientFailure(failure)) {
        return { kind: 'FAILED', id, failure, attempts: attempt + 1 };
      }
    }
  }
  return { kind: 'FAILED', id, failure, attempts: retries + 1 };
}
