import { HttpStatus } from '@nestjs/common';
import {
  ANTIVIRUS_CHECK_NAME,
  ANTIVIRUS_FOUND_REASON,
  ANTIVIRUS_UNAVAILABLE_ERROR_CODE,
  ANTIVIRUS_UNAVAILABLE_MESSAGE,
  ANTIVIRUS_UNAVAILABLE_REASON_CODE,
  ANTIVIRUS_UNEXPECTED_REASON_PREFIX,
  ANTIVIRUS_UNEXPECTED_RESPONSE_REASON_CODE,
  FILE_SECURITY_CHECK_FAILED_ERROR_CODE,
} from '../constants/clamav.constants';
import { FileSecurityRefusalException } from '../errors/file-security-refusal.exception';
import type { FileSecurityCheckResult } from '../../modules/files/types/file-security.types';

/**
 * The stable machine codes of the checks that failed (ADR-262): each failed check's name, plus its reason
 * name without the detail after the colon (`dangerous_extension`, `mime_magic_mismatch`). The antivirus
 * check contributes its name only: its reason is a signature name or a scanner reply, never exposed. A scanner
 * reply that was neither OK nor FOUND contributes `antivirus_unexpected_response` INSTEAD of `antivirus_scan`:
 * it is not a verdict on the file, so a client must not read it as "infected". No file name, content or declared
 * type appears in a code.
 */
export function securityReasonCodes(result: FileSecurityCheckResult): string[] {
  const codes = new Set<string>();
  for (const check of result.checks.filter((c) => !c.passed)) {
    if (
      check.name === ANTIVIRUS_CHECK_NAME &&
      check.reason.startsWith(ANTIVIRUS_UNEXPECTED_REASON_PREFIX)
    ) {
      codes.add(ANTIVIRUS_UNEXPECTED_RESPONSE_REASON_CODE);
      continue;
    }
    codes.add(check.name);
    if (check.name !== ANTIVIRUS_CHECK_NAME) {
      codes.add(check.reason.split(':')[0]?.trim() ?? check.reason);
    }
  }
  return [...codes];
}

function publicReason(check: { name: string; reason: string }): string {
  if (check.name !== ANTIVIRUS_CHECK_NAME) {
    return check.reason;
  }
  if (check.reason.startsWith(ANTIVIRUS_UNEXPECTED_REASON_PREFIX)) {
    return ANTIVIRUS_UNEXPECTED_REASON_PREFIX;
  }
  return check.reason === ANTIVIRUS_UNAVAILABLE_REASON_CODE ? check.reason : ANTIVIRUS_FOUND_REASON;
}

/** The file was refused because our scanner was away and never got it. Not true of a scanner that failed on the file. */
export function isScannerNeverReached(error: unknown): boolean {
  return error instanceof FileSecurityRefusalException && error.scannerNeverReached;
}

/**
 * The ONE mapping from the security pipeline's verdict to an HTTP refusal, shared by every route that
 * takes bytes (ADR-262). A scanner that is the sole failing check is a retryable 503, never a verdict on
 * the file and never the socket error (it names an internal IP); anything else that failed is a 422 with
 * the stable reason codes in the message and in `reasonCodes`. Passing returns normally.
 */
export function throwIfSecurityRefused(result: FileSecurityCheckResult): void {
  if (result.antivirusUnavailable) {
    throw new FileSecurityRefusalException(
      ANTIVIRUS_UNAVAILABLE_MESSAGE,
      ANTIVIRUS_UNAVAILABLE_ERROR_CODE,
      HttpStatus.SERVICE_UNAVAILABLE,
      [ANTIVIRUS_UNAVAILABLE_REASON_CODE],
      result.scannerNeverReached,
    );
  }
  if (!result.passed) {
    const reasons = result.checks
      .filter((check) => !check.passed)
      .map((check) => `${check.name}: ${publicReason(check)}`)
      .join('; ');
    throw new FileSecurityRefusalException(
      `File rejected by security checks: ${reasons}`,
      FILE_SECURITY_CHECK_FAILED_ERROR_CODE,
      HttpStatus.UNPROCESSABLE_ENTITY,
      securityReasonCodes(result),
    );
  }
}
