import { FileErrorCode, type FileErrorParams } from '@claw/shared-types';

import type { VerifyCheck } from './verify-check.enum';

/** Carries a code and numbers only: never file content or a file name (rules/73). */
export class VerifyFailure extends Error {
  constructor(
    readonly errorCode: FileErrorCode,
    readonly errorParams: FileErrorParams,
  ) {
    super(errorCode);
    this.name = 'VerifyFailure';
  }
}

export function failed(check: VerifyCheck, params: FileErrorParams = {}): VerifyFailure {
  return new VerifyFailure(FileErrorCode.VERIFY_FAILED, { check, ...params });
}

/** `what` names the unit; the app then shows a size instead of a bare number. */
export function overLimit(limit: number, got: number, what?: 'bytes'): VerifyFailure {
  return new VerifyFailure(FileErrorCode.LIMIT_EXCEEDED, {
    limit,
    got,
    ...(what === undefined ? {} : { what }),
  });
}
