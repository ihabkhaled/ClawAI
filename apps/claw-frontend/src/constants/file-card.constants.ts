// invariant(wire): the first status poll gap when the live stream is gone.
export const FILE_STATUS_POLL_MS = 2000;

// invariant(math): the gap grows by half each time, up to this, so a slow job is not hammered.
export const FILE_STATUS_POLL_MAX_MS = 10_000;

// invariant(math): a job ends within the server's own timeouts (minutes); past this the card stops watching.
export const FILE_STATUS_MAX_WAIT_MS = 900_000;

// invariant(math): failed status reads in a row before the card stops and offers "Check again".
export const FILE_STATUS_MAX_ERRORS = 5;

// invariant(math): live-stream reconnects before falling back to polling.
export const FILE_STREAM_MAX_ATTEMPTS = 3;

/** Server codes where the same request would be refused again, so no Retry is offered. */
export const FILE_REFUSED_ERROR_CODES: ReadonlySet<string> = new Set([
  'UNSUPPORTED_FORMAT',
  'UNSUPPORTED_SOURCE',
  'SOURCE_MISSING',
  'EXPIRED',
  'SOURCE_CORRUPT',
  'PASSWORD_REQUIRED',
  'WRONG_PASSWORD',
  'PROTECTED_CONTENT',
  'LIMIT_EXCEEDED',
  'PLAN_LIMIT',
  'CREDIT',
  'SCAN_REFUSED',
  'REFUSED_UNSAFE',
  'LINK_IS_A_PAGE',
  'BLOCKED_BY_SITE',
  'BLOCKED_ADDRESS',
  'NO_AUDIO_TRACK',
  'NO_SUBTITLE_TRACK',
  'TARGET_SIZE_UNREACHABLE',
  'XFA_FORM',
  'NEEDS_CONFIRM',
  'CONTENT_TRUNCATED',
  'EMPTY_CONTENT',
  'FILE_GENERATION_NOT_RETRYABLE',
  'FILE_RETRY_LIMIT',
  'FILE_ALLOWANCE_EXHAUSTED',
]);

/** Refusals that say how much of today's allowance is used. */
export const FILE_ALLOWANCE_CODES: ReadonlySet<string> = new Set([
  'FILE_ALLOWANCE_EXHAUSTED',
  'PLAN_LIMIT',
]);

/** What chat-service wrote on a reply while its file was being made; the card says it in the reader's language. */
export const FILE_WRITING_PLACEHOLDER = /^Generating \w+ file\.\.\./u;

/** Reply metadata that marks text the platform wrote about a file, not an answer of a model. */
export const FILE_REPLY_METADATA_KEYS = ['fileTurn', 'linkFile', 'fileTransform'] as const;

/** Bidi controls that can make `exe.gpj` read as a picture: removed from shown file names. */
export const FILE_NAME_BIDI_CONTROLS = /[\u200E\u200F\u061C\u202A-\u202E\u2066-\u2069]/gu;

/** Invisible: text after it is laid out right to left. */
export const RIGHT_TO_LEFT_MARK = '\u200F';
