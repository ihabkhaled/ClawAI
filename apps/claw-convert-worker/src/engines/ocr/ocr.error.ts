import type { FileErrorCode, FileErrorParams } from '@claw/shared-types';

/** An expected refusal, thrown inside the engine and turned into a result by `run`. */
export class OcrRefusal extends Error {
  constructor(
    readonly errorCode: FileErrorCode,
    readonly errorParams?: FileErrorParams,
  ) {
    super(errorCode);
    this.name = 'OcrRefusal';
  }
}
