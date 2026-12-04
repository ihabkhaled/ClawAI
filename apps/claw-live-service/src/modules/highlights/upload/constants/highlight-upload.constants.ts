import { constants } from 'node:fs';

// Limits and fixed values of the video-file source (ADR-254). Admin-editable values are the policy's
// `fileSourceEnabled` and `maxUploadBytes`; everything here is a code constant on purpose.

/** Every chunk but the last is exactly this long. Nginx and the raw parser both allow it. */
export const HIGHLIGHT_UPLOAD_CHUNK_BYTES = 4 * 1024 * 1024;
/** `body-parser` notation of the same limit, for the chunk route's raw parser. */
export const HIGHLIGHT_UPLOAD_CHUNK_BODY_LIMIT = '4mb';
/** Express path of the raw-body chunk route (the only upload route with a raw parser). */
export const HIGHLIGHT_UPLOAD_CHUNK_ROUTE = '/api/v1/highlights/uploads/:id/chunks/:index';
export const HIGHLIGHT_UPLOAD_CHUNK_CONTENT_TYPE = 'application/octet-stream';
/** 20 GiB (the policy's source ceiling) in 4 MiB chunks is 5,120; a request above this is refused. */
export const HIGHLIGHT_UPLOAD_MAX_CHUNKS = 6000;

/** The extensions the picker accepts. The content decides: this is only a first filter. */
export const HIGHLIGHT_UPLOAD_EXTENSIONS: readonly string[] = ['mp4', 'mov', 'webm', 'mkv'];
/** ffprobe `format_name` tokens that are an MP4/MOV file, and those that are Matroska or WebM. */
export const HIGHLIGHT_UPLOAD_MOV_FORMATS: readonly string[] = ['mov', 'mp4'];
export const HIGHLIGHT_UPLOAD_MATROSKA_FORMATS: readonly string[] = ['matroska', 'webm'];

/** An upload nobody touched for this long is dropped, and so is a checked file no job took. */
export const HIGHLIGHT_UPLOAD_ABANDON_MS = 60 * 60_000;
/**
 * An upload that never received a chunk is dropped sooner: it holds a reservation and nothing is lost.
 * A client sends its first 4 MiB chunk within seconds of the create.
 */
export const HIGHLIGHT_UPLOAD_UNTOUCHED_ABANDON_MS = 10 * 60_000;
/**
 * An upload still receiving this long after it began is dropped, whatever its last chunk: one chunk an
 * hour must not hold shared space for weeks. A day takes the largest file at 25 KB a second.
 */
export const HIGHLIGHT_UPLOAD_MAX_AGE_MS = 24 * 60 * 60_000;
/** A create refused because the Free share of the upload space is full (the user's own cap is null). */
export const HIGHLIGHT_UPLOAD_POOL_FULL = 'POOL_FULL';
/** A new upload may replace the caller's own unfinished one only after it has been idle this long. */
export const HIGHLIGHT_UPLOAD_STALE_MS = 2 * 60_000;
/**
 * A check still queued this long after `complete` is refused when no worker holds any check (none alive). The
 * worker's own retry window is 40 minutes (`HIGHLIGHT_UPLOAD_CHECK_BUDGET_MS`); this is the backstop.
 */
export const HIGHLIGHT_UPLOAD_VALIDATING_STUCK_MS = 60 * 60_000;
/** The ceiling no live lease can lift: a check this old is refused, so no upload waits for ever. */
export const HIGHLIGHT_UPLOAD_VALIDATING_MAX_MS = 24 * 60 * 60_000;
/** Rows are kept this long after the file is gone, so the daily cap can count them. */
export const HIGHLIGHT_UPLOAD_ROW_KEEP_MS = 3 * 24 * 60 * 60_000;
/** A folder on the volume with no row is removed once it is this old. */
export const HIGHLIGHT_UPLOAD_ORPHAN_MIN_AGE_MS = 60 * 60_000;
export const HIGHLIGHT_UPLOAD_SWEEP_INTERVAL_MS = 60_000;
export const HIGHLIGHT_UPLOAD_SWEEP_BATCH = 100;

/**
 * Uploads a user may start in a UTC day: `jobsPerDay` of their plan times 3, never fewer than 5. A
 * refused or cancelled upload counts too (abuse limit, not money).
 */
export const HIGHLIGHT_UPLOADS_PER_JOB_FACTOR = 3;

/**
 * A file that claims more seconds than it has bytes for (500 bytes a second, far below any real
 * video) is refused before anything decodes it: a header can say any duration.
 */
export const HIGHLIGHT_UPLOAD_MIN_BYTES_PER_SECOND = 500;

/** Per client and minute. A chunk every 4 MiB is allowed fast enough for a 1 Gbit link. */
export const HIGHLIGHT_UPLOAD_CREATE_THROTTLE = { default: { limit: 10, ttl: 60_000 } };
export const HIGHLIGHT_UPLOAD_CHUNK_THROTTLE = { default: { limit: 600, ttl: 60_000 } };
export const HIGHLIGHT_UPLOAD_COMPLETE_THROTTLE = { default: { limit: 20, ttl: 60_000 } };
export const HIGHLIGHT_UPLOAD_STATUS_THROTTLE = { default: { limit: 240, ttl: 60_000 } };

/** Mode of the upload folder and file: the API container's user and the worker's group read. */
export const HIGHLIGHT_UPLOAD_FILE_MODE = 0o640;

/** `O_NOFOLLOW` where the system has it: a link planted in an upload folder is refused, never opened. */
export const HIGHLIGHT_UPLOAD_NO_LINKS = constants.O_NOFOLLOW ?? 0;

export const HIGHLIGHT_UPLOAD_HOUR_MS = 3_600_000;
