import { FileErrorCode } from '@claw/shared-types';

/** Why a generation failed, as stored and shown. The interface translates each code. */
export const GENERATION_FAILURES = {
  STORAGE_TIMEOUT: {
    code: 'STORAGE_TIMEOUT',
    message: 'The file was made but saving it took too long. No file was kept. Please try again.',
  },
  STORAGE_FAILED: {
    code: 'STORAGE_FAILED',
    message: 'The file was made but could not be saved. No file was kept. Please try again.',
  },
  TIMEOUT: {
    code: 'TIMEOUT',
    message: 'Making the file took too long. No file was kept. Please try again.',
  },
  VERIFY_FAILED: {
    code: 'VERIFY_FAILED',
    message: 'The file that was made did not open correctly, so it was not kept. Please try again.',
  },
  CONVERSION_FAILURE: {
    code: 'CONVERSION_FAILURE',
    message: 'The content could not be turned into this file format. Please try again.',
  },
} as const;

const TRY_AGAIN = 'No file was kept. Please try again.';

/** A refused size with its numbers, for a client that shows this text as it is. */
export function overLimitMessage(got: number | string, limit: number | string): string {
  return `The content is over a size limit: ${String(got)} (limit ${String(limit)}). No file was kept.`;
}

/** The plain sentence of an expected failure, for a client that does not know the code. */
export const FILE_ERROR_MESSAGES: ReadonlyMap<string, string> = new Map(
  Object.entries({
    [FileErrorCode.UNSUPPORTED_FORMAT]: 'This kind of file cannot be made here.',
    [FileErrorCode.UNSUPPORTED_SOURCE]: 'This kind of file cannot be read for this.',
    [FileErrorCode.SOURCE_MISSING]: 'The source file is no longer available.',
    [FileErrorCode.EXPIRED]: 'The source file has expired. Please attach it again.',
    [FileErrorCode.SOURCE_CORRUPT]: 'The source could not be read.',
    [FileErrorCode.LIMIT_EXCEEDED]: 'The content is over a size limit. No file was kept.',
    [FileErrorCode.PLAN_LIMIT]: 'Your plan has no allowance left for this file.',
    [FileErrorCode.CREDIT]: 'There is not enough credit for this file.',
    [FileErrorCode.VERIFY_FAILED]: GENERATION_FAILURES.VERIFY_FAILED.message,
    [FileErrorCode.SCAN_REFUSED]:
      'The security scan refused the file that was made, so it was not kept.',
    [FileErrorCode.SCANNER_UNAVAILABLE]: `The file could not be scanned right now. ${TRY_AGAIN}`,
    [FileErrorCode.TIMEOUT]: GENERATION_FAILURES.TIMEOUT.message,
    [FileErrorCode.BUSY]: `Too many files are being made right now. ${TRY_AGAIN}`,
    [FileErrorCode.ENGINE_UNAVAILABLE]: `This kind of file cannot be made right now. ${TRY_AGAIN}`,
    [FileErrorCode.REFUSED_UNSAFE]: 'The content holds something unsafe, so no file was made.',
  }),
);
