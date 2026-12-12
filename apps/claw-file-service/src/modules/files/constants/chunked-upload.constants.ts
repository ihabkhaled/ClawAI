// Chunked upload — session bounds.
//
// A recording or any large attachment above CHUNKED_UPLOAD_THRESHOLD_BYTES is
// sent as a sequence of chunks instead of one JSON body, so a transient
// network failure loses one chunk (retried) instead of the whole upload
// (restarted from zero). See ChunkedUploadManager for the on-disk session
// format and FilesController for the four endpoints (init/chunk/status/complete).

/** Files at or below this size still use the single-shot /files/upload path. */
export const CHUNKED_UPLOAD_THRESHOLD_BYTES = 4 * 1024 * 1024; // 4MB

/** Per-chunk ceiling. Keeps each request body small regardless of client chunk size. */
export const CHUNKED_UPLOAD_MAX_CHUNK_BYTES = 8 * 1024 * 1024; // 8MB

/**
 * The most sessions one user may hold open at once, and the default of the admin setting
 * `file.chunkedUploadMaxOpenSessionsPerUser` (ADR-262, rule 76). An admin can lower the setting, never raise it
 * above this. Staged chunks are NOT scanned until `complete`, so what a user can park on disk is bounded: this
 * many sessions, each at most its declared size (50 MB), i.e. 500 MB per user, for at most
 * CHUNKED_UPLOAD_SESSION_TTL_MS. A composer attaches a handful of large files at once and aborts a removed one
 * at once; abandoned ones count until swept.
 */
// invariant(security): bounds unscanned staged bytes (cap x 50 MB x 24 h), rule 73, ADR-262
export const CHUNKED_UPLOAD_OPEN_SESSIONS_CEILING = 10;

/** A session cannot declare more chunks than this — bounds directory listing cost. */
export const CHUNKED_UPLOAD_MAX_CHUNKS = 2000;

/** Abandoned sessions (tab closed mid-upload) are purged after this age. */
export const CHUNKED_UPLOAD_SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24h

/** Subdirectory of FILE_STORAGE_PATH that holds in-progress chunk sessions. */
export const CHUNKED_UPLOAD_SESSION_DIR = '.chunk-sessions';

/** uploadId shape emitted by init (crypto.randomUUID) and required by every other endpoint. */
export const CHUNKED_UPLOAD_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Name of the per-session manifest file inside `<session dir>/`. */
export const CHUNKED_UPLOAD_MANIFEST_FILE = 'manifest.json';
