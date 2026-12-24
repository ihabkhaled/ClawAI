import type { FileIngestionStatus } from '../../../generated/prisma';
import type {
  ArchiveOperationAction,
  ArchiveOutputFormat,
  ArchiveOutputProtection,
  ArchiveResultCode,
  FileSlotLimit,
} from '@claw/shared-types';
import type { ArchiveFormat } from '../../../common/enums/archive-format.enum';
import type { FileSlotReservation } from './file-slot.types';
import type { ArchiveEntryHeader } from './zip-expansion.types';

/** An archive on disk about to be probed for a lock. */
export type ArchiveLockRequest = {
  archivePath: string;
  format: ArchiveFormat;
  /** Bounds the listing, as the extractor bounds it. */
  maxEntryCount: number;
};

export type ArchiveLockProbe = {
  /** The entry table was read. */
  readable: boolean;
  /** The entry table itself is encrypted (or the password did not open it). */
  listingLocked: boolean;
  encrypted: ArchiveEntryHeader[];
};

/** What chat asks: the archive, its owner, and candidate passwords from the user's own messages. */
export type ArchiveOperationRequest = {
  fileId: string;
  userId: string;
  action: ArchiveOperationAction;
  passwords: readonly string[];
  protection: ArchiveOutputProtection;
  /** Only for `ArchiveOutputProtection.PASSWORD`. */
  outputPassword?: string;
  /** Absent: ZIP, and a few extracted files are handed back as they are. */
  format?: ArchiveOutputFormat;
  /** Protect a ZIP with ZipCrypto, which Windows Explorer opens, instead of AES-256. */
  windowsCompatible?: boolean;
  /** UNLOCK also says which files are inside. */
  withFiles?: boolean;
  /** EXTRACT hands back only these files of the archive. */
  only?: readonly string[];
  /** The daily slot of this file; see `FileSlotJob`. */
  reservation?: FileSlotReservation | null;
};

/** One format the service can create. */
export type ArchiveOutputKind = {
  archiveFormat: ArchiveFormat;
  extension: string;
  mimeType: string;
};

/** How a new archive is written. */
export type ArchivePackOptions = {
  kind: ArchiveOutputKind;
  password?: string;
  zipCrypto: boolean;
};

/** One entry the archive listed that is not in the delivered output. */
export type ArchiveSkippedFile = {
  path: string;
  status: string;
};

/** A stored file, as chat names it. */
export type ArchiveNamedFile = { fileId: string; filename: string };

export type ArchiveOutputFile = {
  fileId: string;
  filename: string;
  sizeBytes: number;
  encrypted: boolean;
  /** Protected with ZipCrypto, which can be broken. */
  weakEncryption: boolean;
  /** The files after this one, when the archive was taken apart instead of packed again. */
  others?: ArchiveNamedFile[];
};

export type ArchiveOperationResult = {
  code: ArchiveResultCode;
  /** The stored reason of a REFUSED or FAILED archive (e.g. ZIP_BOMB_RATIO). */
  reasonCode?: string;
  sourceFilename: string;
  /** Files delivered (or readable, for UNLOCK). */
  fileCount: number;
  skippedCount: number;
  /** The first skipped entries, for the reply. */
  skipped: ArchiveSkippedFile[];
  /** Which of `passwords` opens the source, when one was proven. */
  sourcePasswordIndex: number | null;
  /** True when the source archive is password-protected. */
  sourceLocked: boolean;
  output?: ArchiveOutputFile;
  /** What an opened archive holds, for UNLOCK asked with `withFiles`. */
  files?: ArchiveNamedFile[];
  /** The plan allows no more files now; read it before `code`. */
  planLimit?: FileSlotLimit;
};

/** The columns `findArchiveState` reads. */
export type ArchiveStateRow = {
  userId: string;
  filename: string;
  mimeType: string;
  ingestionStatus: FileIngestionStatus;
  extractionError: string | null;
  extractionMetadata: unknown;
  storagePath: string;
};

/** An archive built in staging, valid only while its consumer runs. */
export type PackedArchive = {
  stagedPath: string;
  sizeBytes: number;
};

/** The entries left out of an archive, and how many. */
export type ArchiveSkippedSummary = {
  skipped: ArchiveSkippedFile[];
  skippedCount: number;
};

/** What the chat needs to know before it asks for anything. */
export type ArchiveState = {
  isArchive: boolean;
  filename: string;
  ingestionStatus: string;
  /** Password-protected and not yet opened. */
  locked: boolean;
};

/** One extracted child, with what packing needs. */
export type ArchiveChildFile = {
  id: string;
  archivePath: string | null;
  filename: string;
  sizeBytes: number;
  storagePath: string;
};
