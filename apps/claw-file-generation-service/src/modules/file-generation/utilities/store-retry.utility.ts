import { setTimeout as sleep } from 'node:timers/promises';

import { FileErrorCode } from '@claw/shared-types';
import { HttpStatus } from '@nestjs/common';

import { FileJobError } from '../errors/file-job.error';
import { type StoreLimits } from '../types/file-store.types';

/** file-service, or the scanner behind it, is away for a moment: being replaced, reloading, or silent. */
const PASSING_STATUSES: ReadonlySet<unknown> = new Set([
  HttpStatus.BAD_GATEWAY,
  HttpStatus.SERVICE_UNAVAILABLE,
  HttpStatus.GATEWAY_TIMEOUT,
]);

/** No answer at all, or one that says "not now". A refusal of the file itself is never tried again. */
function isPassing(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('isAxiosError' in error)) {
    return false;
  }
  const response: unknown = Reflect.get(error, 'response');
  return response === undefined || PASSING_STATUSES.has(Reflect.get(Object(response), 'status'));
}

/** The scanner behind file-service was away and never got the file. Not said of one that failed on it. */
function isScannerNeverReached(error: unknown): boolean {
  const body: unknown = Reflect.get(Object(Reflect.get(Object(error), 'response')), 'data');
  return Reflect.get(Object(body), 'scannerNeverReached') === true;
}

/**
 * Repeats `store` until it is answered, refused, the job ends or `waitMs` is over; then throws the last failure. When
 * the scanner got the file in none of the tries that is a `FileJobError` of `SCANNER_UNAVAILABLE`: our outage. One try
 * that ended any other way may be the file bringing the scanner down.
 * `store` gets the time it may wait and must be safe to repeat.
 */
export async function withStoreRetries<T>(
  store: (timeoutMs: number) => Promise<T>,
  { attemptMs, waitMs, retryMs }: StoreLimits,
  signal: AbortSignal,
): Promise<T> {
  const deadline = Date.now() + waitMs;
  let isOutage = true;
  for (;;) {
    try {
      return await store(Math.max(1, Math.min(attemptMs, deadline - Date.now())));
    } catch (error: unknown) {
      isOutage &&= isScannerNeverReached(error);
      if (signal.aborted || !isPassing(error) || Date.now() + retryMs >= deadline) {
        throw isOutage && !signal.aborted
          ? new FileJobError(FileErrorCode.SCANNER_UNAVAILABLE)
          : error;
      }
      await sleep(retryMs);
    }
  }
}
