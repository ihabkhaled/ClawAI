import { FileErrorCode, type FileErrorParams } from '@claw/shared-types';

import type { CompareReason } from './compare.enum';

/** An expected failure: the engine turns it into `{ ok: false }`. */
export class CompareError extends Error {
  constructor(
    readonly errorCode: FileErrorCode,
    readonly errorParams?: FileErrorParams,
  ) {
    super(errorCode);
    this.name = 'CompareError';
  }
}

export function corrupt(reason: CompareReason): CompareError {
  return new CompareError(FileErrorCode.SOURCE_CORRUPT, { reason });
}

/** Refuses with the number; a report is never cut. */
export function assertWithin(limit: string, got: number, max: number): void {
  if (got > max) {
    throw new CompareError(FileErrorCode.LIMIT_EXCEEDED, { limit, got, max });
  }
}
