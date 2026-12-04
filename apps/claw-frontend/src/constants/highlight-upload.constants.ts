import { HighlightErrorCode } from '@claw/shared-types';

/** What the file picker and the drop zone accept; the server checks the content again. */
export const HIGHLIGHT_UPLOAD_EXTENSIONS: readonly string[] = ['mp4', 'mov', 'webm', 'mkv'];
export const HIGHLIGHT_UPLOAD_ACCEPT =
  'video/mp4,video/quicktime,video/webm,video/x-matroska,.mp4,.mov,.webm,.mkv';

/** The chunk upload sends raw bytes; this is its content type. */
export const HIGHLIGHT_UPLOAD_CONTENT_TYPE = 'application/octet-stream';

/** Every wait of the upload has a ceiling (never an endless poll). */
export const HIGHLIGHT_UPLOAD_POLL_MS = 1000;
/** The isolated safety check may retry its scanner for up to 20 minutes before it refuses (ADR-259): wait longer. */
export const HIGHLIGHT_UPLOAD_POLL_MAX = 1500;
/**
 * A file above the scanner's own limit is scanned in windows (ADR-272), each of which may take the
 * scanner's full ten minutes: one more window, 600 more polls. The server's windows are 1.5 GiB wide
 * and advance 1.25 GiB; the first one is the base wait above.
 */
export const HIGHLIGHT_UPLOAD_POLLS_PER_WINDOW = 600;
export const HIGHLIGHT_UPLOAD_SCAN_WINDOW_BYTES = 1536 * 1024 ** 2;
export const HIGHLIGHT_UPLOAD_SCAN_WINDOW_STEP_BYTES = 1280 * 1024 ** 2;
export const HIGHLIGHT_UPLOAD_SINGLE_SCAN_MAX_BYTES = 2_147_483_645;
/** The source token is renewed this long before it ends, and never sooner than this from now. */
export const HIGHLIGHT_UPLOAD_REFRESH_EARLY_MS = 60_000;
export const HIGHLIGHT_UPLOAD_REFRESH_MIN_MS = 5000;
/** Failures of one chunk before the whole upload stops with a Retry button. */
export const HIGHLIGHT_UPLOAD_CHUNK_RETRIES = 4;

/** `sessionStorage`: the id of the upload in progress, so a reload can cancel it. */
export const HIGHLIGHT_UPLOAD_SESSION_KEY = 'highlight-upload-id';

/** `HIGHLIGHT_SOURCE_SERVER_BLOCKED` and `HIGHLIGHT_SOURCE_TIMEOUT` mean "upload the file instead". */
export const HIGHLIGHT_UPLOAD_INSTEAD_CODES: ReadonlySet<string> = new Set([
  HighlightErrorCode.HIGHLIGHT_SOURCE_SERVER_BLOCKED,
  HighlightErrorCode.HIGHLIGHT_SOURCE_TIMEOUT,
  HighlightErrorCode.HIGHLIGHT_YOUTUBE_DOWNLOAD_DISABLED,
]);

/** What `platform` holds for an uploaded video in a probe answer and a job view. */
export const HIGHLIGHT_UPLOAD_PLATFORM = 'UPLOAD';

/**
 * The codes of an upload refusal that have their own sentence about a FILE (the link versions talk
 * about a link). Every other code goes through the ordinary Highlight error map.
 */
export const HIGHLIGHT_UPLOAD_ERROR_KEYS: Readonly<Record<string, string>> = {
  [HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED]: 'highlights.upload.errors.unsupported',
  [HighlightErrorCode.HIGHLIGHT_SOURCE_NO_VIDEO]: 'highlights.upload.errors.unsupported',
  [HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE]: 'highlights.upload.errors.unreadable',
  [HighlightErrorCode.HIGHLIGHT_SOURCE_INCOMPLETE]: 'highlights.upload.errors.incomplete',
  [HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG]: 'highlights.upload.errors.tooLong',
  [HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE]: 'highlights.upload.errors.tooLarge',
  [HighlightErrorCode.HIGHLIGHT_CONCURRENCY_LIMIT]: 'highlights.upload.errors.busy',
};

export const HIGHLIGHT_UPLOAD_BYTES_PER_KB = 1024;
export const HIGHLIGHT_UPLOAD_BYTES_PER_MB = 1024 * 1024;
