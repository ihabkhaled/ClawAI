import { FileErrorCode } from '@claw/shared-types';

import type { AudioFailure, Outcome } from './audio.types';

export function fail(
  errorCode: FileErrorCode,
  errorParams?: AudioFailure['errorParams'],
): AudioFailure {
  return errorParams === undefined
    ? { ok: false, errorCode }
    : { ok: false, errorCode, errorParams };
}

export function done<T>(value: T): Outcome<T> {
  return { ok: true, value };
}

/** A refusal that carries the number, so the user is told what the limit is. */
export function overLimit(limit: string, max: number, got: number): AudioFailure {
  return fail(FileErrorCode.LIMIT_EXCEEDED, { limit, max, got: Math.round(got * 100) / 100 });
}
