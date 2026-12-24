import {
  ArchiveOutputFormat,
  ArchiveOutputProtection,
  ArchiveResultCode,
} from '@claw/shared-types';
import { type File, FileIngestionStatus } from '../../../generated/prisma';
import {
  ZIP_PASSWORD_MAX_CHARS,
  ZIP_PASSWORD_PATTERN,
} from '../constants/archive-formats.constants';
import { ARCHIVE_ENCRYPTED_ERROR_CODE } from '../constants/zip-expansion.constants';
import type {
  ArchiveChildFile,
  ArchiveNamedFile,
  ArchiveOperationRequest,
  ArchiveOperationResult,
} from '../types/archive-operation.types';

export function namedFile({ id, filename }: ArchiveChildFile): ArchiveNamedFile {
  return { fileId: id, filename };
}

/** What an opened archive holds, when it was asked for. */
export function listed(
  { withFiles }: ArchiveOperationRequest,
  files: readonly ArchiveChildFile[],
  limit: number,
): Pick<ArchiveOperationResult, 'files'> {
  return withFiles === true ? { files: files.slice(0, limit).map(namedFile) } : {};
}

/** The answer every step starts from: nothing made, nothing proven. */
export function emptyArchiveResult(sourceFilename: string): ArchiveOperationResult {
  return {
    code: ArchiveResultCode.FAILED,
    sourceFilename,
    fileCount: 0,
    skippedCount: 0,
    skipped: [],
    sourcePasswordIndex: null,
    sourceLocked: false,
  };
}

/** The stored reason says the archive (or some of it) waits for a password. */
export function isLockedReason(extractionError: string | null): boolean {
  return extractionError?.startsWith(`${ARCHIVE_ENCRYPTED_ERROR_CODE}:`) === true;
}

// Locked entries still waiting, or never opened at all (a ZIP the service packed, then re-attached).
export function needsOpening(file: File): boolean {
  return isLockedReason(file.extractionError) || file.extractionMetadata === null;
}

/** Null unless the archive is FAILED: the extractor's refusal (bomb, traversal, damaged) stays. */
export function refusedArchiveResult(file: File): ArchiveOperationResult | null {
  if (file.ingestionStatus !== FileIngestionStatus.FAILED) {
    return null;
  }
  const empty = emptyArchiveResult(file.filename);
  return isLockedReason(file.extractionError)
    ? { ...empty, code: ArchiveResultCode.WRONG_PASSWORD }
    : {
        ...empty,
        code: ArchiveResultCode.REFUSED,
        reasonCode: (file.extractionError ?? '').split(':')[0],
      };
}

export function isZipPassword(password: string): boolean {
  return password.length <= ZIP_PASSWORD_MAX_CHARS && ZIP_PASSWORD_PATTERN.test(password);
}

/** A ZIP limits its password; a 7z takes any. */
export function isUsablePassword(
  password: string,
  format: ArchiveOutputFormat | undefined,
): boolean {
  return format === ArchiveOutputFormat.SEVEN_ZIP || isZipPassword(password);
}

/** What makes a request impossible, found before anything is extracted. */
export function requestProblem(request: ArchiveOperationRequest): ArchiveResultCode | null {
  if (request.format === ArchiveOutputFormat.UNSUPPORTED) {
    return ArchiveResultCode.OUTPUT_FORMAT_UNSUPPORTED;
  }
  if (request.protection !== ArchiveOutputProtection.PASSWORD) {
    return null;
  }
  if (request.outputPassword === undefined) {
    return ArchiveResultCode.NEW_PASSWORD_NEEDED;
  }
  return isUsablePassword(request.outputPassword, request.format)
    ? null
    : ArchiveResultCode.NEW_PASSWORD_UNSUPPORTED;
}

/** The password the new archive gets; the source's only when it was proven. */
export function outputPasswordOf(
  request: ArchiveOperationRequest,
  sourceIndex: number | null,
): string | undefined {
  if (request.protection === ArchiveOutputProtection.PASSWORD) {
    return request.outputPassword;
  }
  return request.protection === ArchiveOutputProtection.SOURCE && sourceIndex !== null
    ? request.passwords.at(sourceIndex)
    : undefined;
}
