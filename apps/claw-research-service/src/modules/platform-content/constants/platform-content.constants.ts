/** Platform content adapters (ADR-225, ADR-271): one public page, read as data, nothing stored. */

/** Nest provider token of the adapter registry (`adapters/index.ts`). */
export const PLATFORM_CONTENT_ADAPTERS = 'PLATFORM_CONTENT_ADAPTERS';

export const PLATFORM_CONTENT_MAX_COMMENTS = 20;
export const PLATFORM_CONTENT_MAX_COMMENT_CHARS = 1_000;
export const PLATFORM_CONTENT_MAX_TITLE_CHARS = 300;
export const PLATFORM_CONTENT_MAX_CAPTION_CHARS = 8_000;
export const PLATFORM_CONTENT_MAX_AUTHOR_CHARS = 120;
export const PLATFORM_CONTENT_MAX_TRANSCRIPT_LINES = 2_000;
export const PLATFORM_CONTENT_MAX_TRANSCRIPT_LINE_CHARS = 500;
export const PLATFORM_CONTENT_MAX_IMAGE_NOTES = 10;
export const PLATFORM_CONTENT_MAX_IMAGE_NOTE_CHARS = 500;
export const PLATFORM_CONTENT_MAX_WARNINGS = 10;
export const PLATFORM_CONTENT_MAX_URL_CHARS = 2_048;

/** One body, in bytes (the shared platform GET caps at 1 MiB too). */
export const PLATFORM_CONTENT_MAX_BODY_BYTES = 1024 * 1024;

export const PLATFORM_CONTENT_DEFAULT_TIMEOUT_MS = 15_000;
export const PLATFORM_CONTENT_MIN_TIMEOUT_MS = 1_000;
export const PLATFORM_CONTENT_MAX_TIMEOUT_MS = 30_000;
/** Part of a read's budget the live read leaves for the web-archive fallback. */
export const PLATFORM_CONTENT_ARCHIVE_SHARE = 0.4;
/** Longest the scan of one body is waited for (file-service's own ClamAV deadline is 90 s; bodies here are small). */
export const PLATFORM_CONTENT_SCAN_TIMEOUT_MS = 30_000;
export const PLATFORM_CONTENT_SCAN_PATH = '/api/v1/internal/files/scan';

export const PLATFORM_CONTENT_ACCEPT_JSON = 'application/json';
export const PLATFORM_CONTENT_ACCEPT_HTML = 'text/html';

/** Wayback: availability lookup, then the raw (`id_`) snapshot. Both hosts are on `PLATFORM_API_FIXED_HOSTS`. */
export const PLATFORM_CONTENT_WAYBACK_AVAILABILITY_URL = 'https://archive.org/wayback/available';
export const PLATFORM_CONTENT_ARCHIVE_HOSTS: readonly string[] = ['archive.org', 'web.archive.org'];

/** Results asked of the research search for a snippet. */
export const PLATFORM_CONTENT_SNIPPET_MAX_RESULTS = 5;

export const PLATFORM_CONTENT_TITLE_AUTHOR_MISSING = 'title and author unavailable';
