import { FileErrorCode, type FileErrorParams } from '@claw/shared-types';

/** An expected failure; the engine turns it into the job result. */
export class ArchiveError extends Error {
  constructor(
    readonly errorCode: FileErrorCode,
    readonly errorParams?: FileErrorParams,
  ) {
    super(errorCode);
  }
}

export function corrupt(): ArchiveError {
  return new ArchiveError(FileErrorCode.SOURCE_CORRUPT);
}

export function overLimit(limit: string, got: number, max: number): ArchiveError {
  return new ArchiveError(FileErrorCode.LIMIT_EXCEEDED, { limit, got, max });
}

/** A full scratch disk says nothing about the user's file: other jobs share it, so try again. */
export function isDiskFull(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOSPC';
}
