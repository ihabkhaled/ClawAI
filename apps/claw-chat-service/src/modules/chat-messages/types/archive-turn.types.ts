import type { ArchiveOutputFormat, ArchiveResultCode } from '@claw/shared-types';

import type { ChatMessage } from '../../../generated/prisma';
import type { ArchiveTurnAction } from '../../../common/enums';
import type { LlmResponse } from './execution.types';

/** file-service's answer about one file (`internal/files/:id/archive-state`). */
export type ArchiveStateResponse = {
  isArchive: boolean;
  filename: string;
  ingestionStatus: string;
  locked: boolean;
};

/** file-service's answer to an operation (`internal/files/:id/archive-operation`). */
export type ArchiveOperationResponse = {
  code: ArchiveResultCode;
  reasonCode?: string;
  sourceFilename: string;
  fileCount: number;
  skippedCount: number;
  skipped: Array<{ path: string; status: string }>;
  sourcePasswordIndex: number | null;
  sourceLocked: boolean;
  output?: {
    fileId: string;
    filename: string;
    sizeBytes: number;
    encrypted: boolean;
    weakEncryption?: boolean;
  };
};

export type ArchiveOperationCall = {
  fileId: string;
  userId: string;
  action: string;
  passwords: string[];
  protection: string;
  outputPassword?: string;
  format?: ArchiveOutputFormat;
  windowsCompatible?: boolean;
};

/** The archive this turn is about. */
export type ArchiveTarget = ArchiveStateResponse & { fileId: string; attachedNow: boolean };

/** What one turn knows about its archive before anything is done. */
export type ArchiveTurnState = {
  target: ArchiveTarget;
  latest: ChatMessage;
  previousResult: string | null;
} & ArchiveTurnPasswords;

/** What the user's messages said about passwords, for one turn. */
export type ArchiveTurnPasswords = {
  earlier: ChatMessage[];
  latestPasswords: string[];
  /** Those of the latest message that may protect a new archive. */
  latestClear: string[];
  passwords: string[];
  /** Every value of the thread that may protect a new archive. */
  clearPasswords: string[];
};

/** Which new password the user asked the new archive to have. */
export type ArchiveNewPassword =
  | { kind: 'NONE' }
  | { kind: 'SAME' }
  | { kind: 'UNSPECIFIED' }
  | { kind: 'CANDIDATE'; index: number };

export type ArchivePlan = {
  action: ArchiveTurnAction;
  newPassword: ArchiveNewPassword;
  /** Absent when the user named no format. */
  format?: ArchiveOutputFormat;
  /** A ZIP that Windows Explorer can open was asked for. */
  windowsCompatible?: boolean;
};

export type ArchivePlannerInput = {
  filename: string;
  locked: boolean;
  attachedNow: boolean;
  previousResult: string | null;
  /** Masked: passwords read as SECRET_n. */
  latest: string;
  /** Masked, newest first. */
  earlier: string[];
};

export type ArchiveTurnRequest = {
  userId: string;
  threadId: string;
  /** The window up to and including the turn's user message, oldest first. */
  messages: ChatMessage[];
};

/**
 * What the archive step did with a turn. `reply` is the whole answer (no model runs);
 * otherwise the normal pipeline goes on, with `fileIds` added to what the model reads.
 */
export type ArchiveTurnOutcome = {
  reply: { response: LlmResponse; metadata: Record<string, unknown> } | null;
  fileIds: string[];
};
