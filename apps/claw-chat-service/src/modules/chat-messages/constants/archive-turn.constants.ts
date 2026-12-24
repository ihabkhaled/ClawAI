import { ArchiveResultCode } from '@claw/shared-types';

import { ArchiveTurnAction } from '../../../common/enums';

import type { ArchiveTurnOutcome } from '../types/archive-turn.types';

const ASKED_CODES = {
  archive: [ArchiveResultCode.PASSWORD_REQUIRED, ArchiveResultCode.WRONG_PASSWORD],
  newZip: [ArchiveResultCode.NEW_PASSWORD_NEEDED, ArchiveResultCode.NEW_PASSWORD_UNSUPPORTED],
} as const;

/** Results after which a one-word reply is a password. */
export const ASKED_FOR_ARCHIVE_PASSWORD: ReadonlySet<string> = new Set(ASKED_CODES.archive);
export const ASKED_FOR_NEW_PASSWORD: ReadonlySet<string> = new Set(ASKED_CODES.newZip);

/** Ingestion states that are not finished yet. */
export const ARCHIVE_STILL_READING: ReadonlySet<string> = new Set(['PENDING', 'PROCESSING']);

/** Recorded as the provider and model of a reply file-service produced: no model ran (ADR-312). */
export const ARCHIVE_PROVIDER = 'ARCHIVE';
export const ARCHIVE_MODEL = 'file-service';

/** What a masked password reads as in the planner prompt: SECRET_1, SECRET_2, ... */
export const ARCHIVE_SECRET_PREFIX = 'SECRET_';

/** What replaces a password wherever the text leaves this turn (routing, research, memory, history). */
export const ARCHIVE_PASSWORD_REDACTION = '[password hidden]';

export const ARCHIVE_PLANNER_MESSAGE_MAX_CHARS = 1_500;

/** A password is never longer than this (WinZip AES stops at 99). */
export const ARCHIVE_CANDIDATE_MAX_CHARS = 99;

/** A turn with no archive step: nothing answered, nothing added, nothing to hide. */
export const NO_ARCHIVE_TURN: ArchiveTurnOutcome = { reply: null, fileIds: [] };

/** Results after which naming a format alone repeats the request in that format. */
export const ASKED_FOR_FORMAT: ReadonlySet<string> = new Set([
  ArchiveResultCode.OUTPUT_FORMAT_UNSUPPORTED,
  ArchiveResultCode.NEW_PASSWORD_UNSUPPORTED,
]);

/** Where a reply that asks something keeps the request it interrupted. */
export const ARCHIVE_REQUEST_METADATA_KEY = 'archiveRequest';

/** Actions that give the user a file. */
export const FILE_ACTIONS: ReadonlySet<ArchiveTurnAction> = new Set([
  ArchiveTurnAction.EXTRACT,
  ArchiveTurnAction.REPACKAGE,
]);
