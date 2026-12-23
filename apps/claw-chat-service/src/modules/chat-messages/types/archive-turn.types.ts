import type { ArchiveOutputFormat, ArchiveResultCode, FileIntent } from '@claw/shared-types';

import type { ChatMessage } from '../../../generated/prisma';
import type { ArchiveTurnAction } from '../../../common/enums';
import type { LlmResponse } from './execution.types';
import type { FilePlanLimit, FileSlot } from './file-render.types';

/** file-service's answer about one file (`internal/files/:id/archive-state`). */
export type ArchiveStateResponse = {
  isArchive: boolean;
  filename: string;
  ingestionStatus: string;
  locked: boolean;
};

/** file-service's answer to an operation (`internal/files/:id/archive-operation`). */
/** A stored file that came out of an archive. */
export type ArchivedFile = { fileId: string; filename: string };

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
    /** The files after this one, when the archive was taken apart. */
    others?: ArchivedFile[];
  };
  /** What an opened archive holds, when it was asked for. */
  files?: ArchivedFile[];
  /** Read before `code`: nothing was made because the plan allows no more files. */
  planLimit?: FilePlanLimit | undefined;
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
  /** Opening it also says which files are inside. */
  withFiles?: true;
  /** Only these files are taken out. */
  only?: string[];
  /** The allowance slot of the archive or files made. Opening one costs nothing. */
  reservation?: FileSlot;
};

/** An archive of this user, by its id. */
export type FoundArchive = ArchiveStateResponse & { fileId: string };

/** The archive this turn is about. */
export type ArchiveTarget = FoundArchive & {
  attachedNow: boolean;
  /** Made in this chat, not sent by the user. */
  delivered: boolean;
};

/** What one turn knows about its archive before anything is done. */
export type ArchiveTurnState = {
  target: ArchiveTarget;
  latest: ChatMessage;
  previousResult: string | null;
  /** The request the last reply asked something about. */
  openRequest: ArchiveOpenRequest | null;
  interrupted: ArchivePlan | null;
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
  /** Asked to be open, and not only silent about it. */
  | { kind: 'REMOVED' }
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

/**
 * A request that waits for a password or a format, stored with the question. It says where a new
 * password was given, never the password.
 */
export type ArchiveOpenRequest = {
  fileId: string;
  action: ArchiveTurnAction;
  lock: ArchiveNewPassword['kind'];
  format?: ArchiveOutputFormat;
  windowsCompatible?: boolean;
  given?: { messageId: string; index: number };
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
  /** Routing read this turn as work on this archive. */
  step?: { fileId: string; intent: FileIntent };
  /** Routing read nothing, so the archive made last in this chat may be the one meant. */
  withDelivered?: boolean;
  /** Routing sent this turn to a file or media generator. */
  isGenerationTurn?: boolean;
  /** The language routing read in the message (two letters), for turns that have no `step`. */
  language?: string;
};

/**
 * What the archive step did with a turn. `reply` is the whole answer (no model runs);
 * otherwise the normal pipeline goes on, with `fileIds` added to what the model reads.
 */
export type ArchiveTurnOutcome = {
  reply: { response: LlmResponse; metadata: Record<string, unknown> } | null;
  fileIds: string[];
};
