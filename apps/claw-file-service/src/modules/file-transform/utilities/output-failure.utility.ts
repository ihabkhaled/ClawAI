import { VerifyFailure } from '@claw/shared-output-verify';
import { FileErrorCode } from '@claw/shared-types';

import { ANTIVIRUS_UNAVAILABLE_ERROR_CODE } from '../../../common/constants/clamav.constants';
import { FileSecurityRefusalException } from '../../../common/errors/file-security-refusal.exception';
import type { TransformRefusal } from '../types/file-transform.types';
import { refuse } from './transform-refusal.utility';

/** The refusal behind an error of the scan or the check, or null for a fault of the storage itself. */
export function refusalOf(error: unknown): TransformRefusal | null {
  if (error instanceof VerifyFailure) {
    return refuse(error.errorCode, error.errorParams);
  }
  if (error instanceof FileSecurityRefusalException) {
    return error.code === ANTIVIRUS_UNAVAILABLE_ERROR_CODE
      ? refuse(FileErrorCode.SCANNER_UNAVAILABLE)
      : refuse(FileErrorCode.SCAN_REFUSED, { reason: error.reasonCodes.join(',') });
  }
  return null;
}
