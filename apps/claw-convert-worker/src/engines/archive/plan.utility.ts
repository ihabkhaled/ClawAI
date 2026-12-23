import {
  ArchiveResultCode,
  FileErrorCode,
  FileFormat,
  type FileJob,
  type FileOp,
  FileOpType,
  FilePasswordMode,
  FileQuality,
} from '@claw/shared-types';

import {
  ARCHIVE_INPUT_FORMATS,
  ARCHIVE_OUTPUT_FORMATS,
  COMPRESSION_LEVEL_DEFAULT,
  COMPRESSION_LEVEL_HIGH,
  COMPRESSION_LEVEL_LOW,
  LOCKABLE_FORMATS,
  MAX_PASSWORD_CHARS,
  ZIP_PASSWORD,
} from './archive.constants';
import { ArchiveError, overLimit } from './archive.error';
import type { ArchivePlan, ArchiveSettingValues } from './archive.types';

export const SUPPORTED_OPS: ReadonlySet<FileOpType> = new Set([
  FileOpType.MERGE,
  FileOpType.ENTRIES,
  FileOpType.COMPRESS,
  FileOpType.METADATA,
  FileOpType.PASSWORD,
]);

/** What may go with taking files out. */
export const EXTRACTION_OPS: ReadonlySet<FileOpType> = new Set([
  FileOpType.ENTRIES,
  FileOpType.PASSWORD,
]);

const LEVELS = new Map<FileQuality, number>([
  [FileQuality.LOW, COMPRESSION_LEVEL_LOW],
  [FileQuality.HIGH, COMPRESSION_LEVEL_HIGH],
]);

function find<T extends FileOpType>(
  ops: readonly FileOp[],
  type: T,
): Extract<FileOp, { type: T }> | undefined {
  return ops.find((op): op is Extract<FileOp, { type: T }> => op.type === type);
}

/** The password of the given mode, or null when the job has no such op. */
function passwordOf(job: FileJob, mode: FilePasswordMode): string | null {
  const op = job.ops.find((item) => item.type === FileOpType.PASSWORD && item.mode === mode);
  if (op?.type !== FileOpType.PASSWORD) {
    return null;
  }
  const secret = job.secrets?.get(op.passwordRef) ?? '';
  if (secret === '' || /\p{Cc}/u.test(secret)) {
    throw new ArchiveError(FileErrorCode.PASSWORD_REQUIRED);
  }
  if ([...secret].length > MAX_PASSWORD_CHARS) {
    throw overLimit('passwordChars', [...secret].length, MAX_PASSWORD_CHARS);
  }
  return secret;
}

/** Never an unprotected archive instead of a protected one, and never a password that does nothing. */
function refusePassword(job: FileJob, openWith: string | null, lockWith: string | null): void {
  if (lockWith !== null && !LOCKABLE_FORMATS.has(job.outputFormat)) {
    throw new ArchiveError(FileErrorCode.UNSUPPORTED_FORMAT);
  }
  if (lockWith !== null && job.outputFormat === FileFormat.ZIP && !ZIP_PASSWORD.test(lockWith)) {
    throw new ArchiveError(FileErrorCode.PASSWORD_REQUIRED, {
      reason: ArchiveResultCode.NEW_PASSWORD_UNSUPPORTED,
    });
  }
  // Several files: only a merge opens the archives among them, and all with the one password.
  const isOpened = job.inputs.length === 1 || job.ops.some((op) => op.type === FileOpType.MERGE);
  const canOpen = isOpened && job.inputs.some((input) => LOCKABLE_FORMATS.has(input.format));
  if (openWith !== null && !canOpen) {
    throw new ArchiveError(FileErrorCode.UNSUPPORTED_SOURCE);
  }
}

function positions(values: unknown, max: number): number[] {
  const list = Array.isArray(values) ? (values as unknown[]) : [];
  const valid = list.every(
    (value) => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= max,
  );
  if (list.length === 0 || !valid || new Set(list).size !== list.length) {
    throw new ArchiveError(FileErrorCode.SOURCE_MISSING);
  }
  return list as number[];
}

function refuseByOps(job: FileJob): void {
  if (job.ops.some((op) => !SUPPORTED_OPS.has(op.type))) {
    throw new ArchiveError(FileErrorCode.UNSUPPORTED_FORMAT);
  }
}

function refuseBySwitches(job: FileJob, settings: ArchiveSettingValues): void {
  if (!settings.enabled) {
    throw new ArchiveError(FileErrorCode.ENGINE_UNAVAILABLE);
  }
  if (!settings.rarOpenEnabled && job.inputs.some((input) => input.format === FileFormat.RAR)) {
    throw new ArchiveError(FileErrorCode.UNSUPPORTED_SOURCE);
  }
  const tarOut = job.outputFormat === FileFormat.TAR || job.outputFormat === FileFormat.TAR_GZ;
  if (tarOut && !settings.tarOutputEnabled) {
    throw new ArchiveError(FileErrorCode.UNSUPPORTED_FORMAT);
  }
}

/** Every input exactly once: an order that leaves a file out would lose it without a word. */
function mergeOrder(order: readonly number[], inputs: number): number[] {
  const taken = positions(order, inputs);
  if (taken.length !== inputs) {
    throw new ArchiveError(FileErrorCode.SOURCE_MISSING, { limit: inputs, got: taken.length });
  }
  return taken.map((position) => position - 1);
}

/** Range-checks every value the ops carry; the header only checked their shape. */
export function planJob(job: FileJob, settings: ArchiveSettingValues): ArchivePlan {
  refuseBySwitches(job, settings);
  refuseByOps(job);
  const entriesOp = find(job.ops, FileOpType.ENTRIES);
  const mergeOp = find(job.ops, FileOpType.MERGE);
  const compress = find(job.ops, FileOpType.COMPRESS);
  // Positions count within one listing, so they need exactly one archive.
  if (entriesOp !== undefined && job.inputs.length !== 1) {
    throw new ArchiveError(FileErrorCode.UNSUPPORTED_SOURCE);
  }
  const order =
    mergeOp?.order === undefined
      ? job.inputs.map((_input, index) => index)
      : mergeOrder(mergeOp.order, job.inputs.length);
  const openWith = passwordOf(job, FilePasswordMode.REMOVE);
  const lockWith = passwordOf(job, FilePasswordMode.ADD);
  refusePassword(job, openWith, lockWith);
  return {
    openWith,
    lockWith,
    entries:
      entriesOp === undefined ? null : new Set(positions(entriesOp.include, job.limits.maxEntries)),
    merge: mergeOp !== undefined,
    order,
    level: LEVELS.get(compress?.quality ?? FileQuality.MEDIUM) ?? COMPRESSION_LEVEL_DEFAULT,
    targetBytes: compress?.targetBytes ?? null,
  };
}

export function isPacking(job: FileJob): boolean {
  return ARCHIVE_OUTPUT_FORMATS.has(job.outputFormat);
}

export function isArchiveInput(format: FileFormat): boolean {
  return ARCHIVE_INPUT_FORMATS.has(format);
}
