import type { FileErrorCode, FileErrorParams } from '@claw/shared-types';

/** An expected failure: the engine turns it into `{ ok: false }`. */
export class DataError extends Error {
  constructor(
    readonly errorCode: FileErrorCode,
    readonly errorParams?: FileErrorParams,
  ) {
    super(errorCode);
    this.name = 'DataError';
  }
}
