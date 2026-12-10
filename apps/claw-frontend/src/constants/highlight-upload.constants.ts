import { HighlightErrorCode } from '@claw/shared-types';

/** What the file picker and the drop zone accept; the server checks the content again. */
export const HIGHLIGHT_UPLOAD_EXTENSIONS: readonly string[] = ['mp4', 'mov', 'webm', 'mkv'];
export const HIGHLIGHT_UPLOAD_ACCEPT =
  'video/mp4,video/quicktime,video/webm,video/x-matroska,.mp4,.mov,.webm,.mkv';

/** The chunk upload sends raw bytes; this is its content type. */
export const HIGHLIGHT_UPLOAD_CONTENT_TYPE = 'application/octet-stream';

/** Every wait of the upload has a ceiling (never an endless poll). */
export const HIGHLIGHT_UPLOAD_POLL_MS = 1000;
/** The server refuses a safety check it cannot finish within an hour (ADR-259, ADR-272): wait that long. */
export const HIGHLIGHT_UPLOAD_POLL_MAX = 3600;
/**
 * A file above the scanner's own limit is scanned in windows (ADR-272), each of which the server
 * allows twenty minutes: one more window, 1200 more polls. The server's windows are 1.5 GiB wide
 * and advance 1.25 GiB; the first one is the base wait above.
 */
export const HIGHLIGHT_UPLOAD_POLLS_PER_WINDOW = 1200;
export const HIGHLIGHT_UPLOAD_SCAN_WINDOW_BYTES = 1536 * 1024 ** 2;
export const HIGHLIGHT_UPLOAD_SCAN_WINDOW_STEP_BYTES = 1280 * 1024 ** 2;
export const HIGHLIGHT_UPLOAD_SINGLE_SCAN_MAX_BYTES = 2_147_483_645;
/** The source token is renewed this long before it ends, and never sooner than this from now. */
export const HIGHLIGHT_UPLOAD_REFRESH_EARLY_MS = 60_000;
export const HIGHLIGHT_UPLOAD_REFRESH_MIN_MS = 5000;
/** Failures of one chunk before the whole upload stops with a Retry button. */
export const HIGHLIGHT_UPLOAD_CHUNK_RETRIES = 4;
/**
 * A server restart answers nothing, or 502/503/504, for longer than those few tries last. Those are
 * asked again for a few minutes: never past this many tries, nor past this long.
 */
export const HIGHLIGHT_UPLOAD_OUTAGE_STATUSES: ReadonlySet<number> = new Set([0, 502, 503, 504]);
export const HIGHLIGHT_UPLOAD_OUTAGE_TRIES = 40;
export const HIGHLIGHT_UPLOAD_OUTAGE_BUDGET_MS = 5 * 60_000;

/**
 * `localStorage`: what a reload or a reopened browser needs to continue an upload (ADR-254): its id,
 * owner, size, extension, last-modified time and the name (shown to its owner only). Never the bytes,
 * never a token.
 */
export const HIGHLIGHT_UPLOAD_RECORD_KEY = 'claw-highlight-upload';
/** IndexedDB: the file handle (Chromium), so "Continue" needs a permission and not a new pick. */
export const HIGHLIGHT_UPLOAD_HANDLE_DB = 'claw-highlight-upload';
export const HIGHLIGHT_UPLOAD_HANDLE_STORE = 'handles';
/** Web Lock held by the tab that is sending, so two tabs never upload at once. */
export const HIGHLIGHT_UPLOAD_LOCK_NAME = 'claw-highlight-upload';

/** What `showOpenFilePicker` offers. */
export const HIGHLIGHT_UPLOAD_PICKER_ACCEPT: Readonly<Record<string, string[]>> = {
  'video/mp4': ['.mp4'],
  'video/quicktime': ['.mov'],
  'video/webm': ['.webm'],
  'video/x-matroska': ['.mkv'],
};

/** Offline: how long one wait for the connection lasts, how many waits, and the total (never endless). */
export const HIGHLIGHT_UPLOAD_OFFLINE_WAIT_MS = 30_000;
export const HIGHLIGHT_UPLOAD_OFFLINE_MAX_WAITS = 100;
/** Under an hour: after this an offline upload stops with a Retry button. */
export const HIGHLIGHT_UPLOAD_OFFLINE_BUDGET_MS = 55 * 60_000;
/** Failed token renewals (network) before a ready upload is shown as no longer available. */
export const HIGHLIGHT_UPLOAD_REFRESH_RETRIES = 3;

/** The container signatures, mirrored from the server's `highlightUploadSniff`. */
export const HIGHLIGHT_UPLOAD_SNIFF_BYTES = 16;
export const HIGHLIGHT_UPLOAD_FIRST_ATOMS: readonly string[] = [
  'ftyp',
  'moov',
  'mdat',
  'free',
  'skip',
  'wide',
  'pnot',
  'junk',
];
export const HIGHLIGHT_UPLOAD_EBML_MAGIC: readonly number[] = [0x1a, 0x45, 0xdf, 0xa3];

/** The server's completeness tolerance (`highlightCompletenessToleranceMs`): 5 s or 0.5%, the larger. */
export const HIGHLIGHT_UPLOAD_TOLERANCE_MIN_MS = 5000;
export const HIGHLIGHT_UPLOAD_TOLERANCE_PER_MILLE = 5;

/** Bounds of the pre-flight header reading: hostile or truncated input can never make it loop. */
export const HIGHLIGHT_PREFLIGHT_MAX_ELEMENTS = 4000;
export const HIGHLIGHT_PREFLIGHT_MAX_DEPTH = 8;
/** How long the `<video preload=metadata>` fallback may take. */
export const HIGHLIGHT_PREFLIGHT_VIDEO_TIMEOUT_MS = 8000;

export const HIGHLIGHT_MP4_HEADER_BYTES = 8;
export const HIGHLIGHT_MP4_LARGE_HEADER_BYTES = 16;
/** Enough of any `mvhd`, `hdlr` or `stsd` box for the fields read from it. */
export const HIGHLIGHT_MP4_FIELD_BYTES = 64;
export const HIGHLIGHT_MP4_CONTAINERS: readonly string[] = ['moov', 'mdia', 'minf', 'stbl'];

export const HIGHLIGHT_MKV_ID = {
  SEGMENT: 0x18538067,
  INFO: 0x1549a966,
  TIMECODE_SCALE: 0x2ad7b1,
  DURATION: 0x4489,
  TRACKS: 0x1654ae6b,
  TRACK_ENTRY: 0xae,
  TRACK_TYPE: 0x83,
  VIDEO: 0xe0,
  PIXEL_WIDTH: 0xb0,
  PIXEL_HEIGHT: 0xba,
  CLUSTER: 0x1f43b675,
} as const;
export const HIGHLIGHT_MKV_VIDEO_TRACK_TYPE = 1;
/** An element header: at most 4 id bytes and 8 size bytes. */
export const HIGHLIGHT_MKV_HEADER_BYTES = 12;
export const HIGHLIGHT_MKV_DEFAULT_TIMECODE_SCALE = 1_000_000;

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
