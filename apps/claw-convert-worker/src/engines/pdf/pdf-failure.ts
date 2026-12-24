import { FileErrorCode, type FileErrorParams } from '@claw/shared-types';

import type { PdfReason } from './pdf-reason.enum';
import type { PdfFailureDetails } from './pdf.types';

/** An expected failure. The engine turns it into a result; it never leaves the engine. */
export class PdfFailure extends Error {
  readonly details: PdfFailureDetails;

  constructor(errorCode: FileErrorCode, errorParams?: FileErrorParams) {
    super(errorCode);
    this.details = { errorCode, ...(errorParams && { errorParams }) };
  }
}

export function fail(errorCode: FileErrorCode, errorParams?: FileErrorParams): never {
  throw new PdfFailure(errorCode, errorParams);
}

export function refuse(reason: PdfReason, params: FileErrorParams = {}): never {
  return fail(FileErrorCode.CONVERSION_FAILED, { reason, ...params });
}

export function overLimit(limit: number, got: number, what: string): never {
  return fail(FileErrorCode.LIMIT_EXCEEDED, { limit, got, what });
}
