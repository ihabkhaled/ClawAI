/** Refusals of workspace-service's file delivery that have their own sentence (`chat.fileCard.send.errors`). */
export const FILE_SEND_ERROR_CODES: ReadonlySet<string> = new Set([
  'ENGINE_UNAVAILABLE',
  'SOURCE_MISSING',
  'LIMIT_EXCEEDED',
  'PLAN_LIMIT',
  'SCAN_REFUSED',
  'SCANNER_UNAVAILABLE',
  'EXPIRED',
  'DELIVERY_NO_EMAIL_ADDRESS',
  'DELIVERY_EMAIL_UNAVAILABLE',
  'DELIVERY_DRIVE_NOT_CONNECTED',
  'STORAGE_FAILED',
  'DELIVERY_UNCERTAIN',
]);

// invariant(wire): chat-service names the progress stages of a file turn `file-turn:<step>` (reading, making, checking).
export const FILE_TURN_STAGE_PREFIX = 'file-turn:';

// invariant(math): names shown in one note before "…"; the archive listing has them all.
export const FILE_NOTE_MAX_NAMES = 8;

// invariant(wire): a gap between saves, so a browser does not drop the second of two downloads at once.
export const DOWNLOAD_ALL_GAP_MS = 400;
