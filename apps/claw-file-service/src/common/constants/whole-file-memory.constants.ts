/**
 * How many bytes of uploaded files the service holds in memory at once (2026-11-29).
 *
 * Finishing a 45 MB upload holds the file several times over: the bytes, their base64 copy for the
 * `content` column and the copies the database driver makes while it writes that column; reading
 * it back for extraction holds the bytes, the decoded text and the same driver copies again. Six
 * uploads finishing together peaked the service near 1.5 GB. Work on whole files therefore waits
 * for a place in a byte budget (`ByteBudget`): files that fit together run together, the rest
 * start as earlier ones finish. Nothing stored or returned changes, only when each one runs.
 */

/**
 * 64 MiB: one file of any size up to the 50 MB upload cap, or two of up to 32 MB. Finishing one
 * 45 MB upload measured about 400 MB above an idle service while it runs (the bytes, the base64
 * copy and the driver's copies of it), so work on large files is kept to about one at a time.
 * The memory the process holds afterwards is garbage the runtime has not collected yet, which
 * this budget cannot shorten.
 */
export const WHOLE_FILE_MEMORY_BUDGET_BYTES = 64 * 1024 * 1024;

/** Below this a file is too small to matter, so it never waits behind a large one. */
export const WHOLE_FILE_MEMORY_BYPASS_BYTES = 1024 * 1024;

/**
 * The longest a file waits for its place. Finishing an upload takes seconds, so a wait this long
 * means a place is held by something stuck: the file then starts anyway, as it did before the
 * budget existed. Below the 150 s nginx allows a request on `/api/v1/files`.
 */
export const WHOLE_FILE_MEMORY_MAX_WAIT_MS = 90_000;

/*
 * The paths below held whole files too, with no bound (measured 2026-11-30, six at once, from an
 * idle service of about 200 MiB; docs/04-backend/service-guide-file.md, "What else holds a whole
 * file").
 */

/**
 * `GET /internal/files/:id/content`: one answer holds the row's text and the JSON built from it
 * until the reader has it all. Its own budget, so a chat turn never waits behind an upload. Same
 * size as the budget above. Six reads of 45 MB files with their bytes peaked at 2,091 MiB.
 */
export const CONTENT_READ_BUDGET_BYTES = 64 * 1024 * 1024;

/** Below chat-service's 30 s content timeout (`FILE_CONTENT_FETCH_TIMEOUT_MS`). */
export const CONTENT_READ_MAX_WAIT_MS = 20_000;

/**
 * Large request bodies. A body is parsed whole (raw bytes, the string, the object) before any route
 * or guard runs, so nothing inside a route can bound it: every concurrent 60 MB upload added its
 * own copies. A request that declares this much waits before its body is read, and the unread bytes
 * stay with the sender. 96 MiB: one body of the largest accepted size (75 MB) or several mid-sized
 * ones. The bypass lets upload chunks (about 3 MB) and transcription chunks through untouched.
 */
export const REQUEST_BODY_BUDGET_BYTES = 96 * 1024 * 1024;
export const REQUEST_BODY_BYPASS_BYTES = 8 * 1024 * 1024;

/** Below the browser's 30 s upload timeout. */
export const REQUEST_BODY_MAX_WAIT_MS = 25_000;

/**
 * Archive expansion writes up to `file.archive.maxExtractedSizeMb` (500 MB) into a 1 GiB tmpfs, which is
 * memory. Three at once filled it: 1,000 MiB of tmpfs, and one archive failed with ENOSPC. One at a
 * time; an archive inside an archive runs in its parent's turn.
 */
export const ARCHIVE_EXPANSION_SLOTS = 1;
export const ARCHIVE_EXPANSION_MAX_WAIT_MS = 300_000;

/**
 * Each on-demand video frame request runs ffmpeg (about 100 MiB each; six at once added 621 MiB of
 * child processes). The wait stays below chat-service's 15 s `VIDEO_FRAMES_FETCH_TIMEOUT_MS`.
 */
export const VIDEO_FRAME_SLOTS = 2;
export const VIDEO_FRAME_SLOT_MAX_WAIT_MS = 8_000;

/** The largest JSON body any route takes (a 15 MB file is a base64 body of about 21 MB). */
export const REQUEST_JSON_BODY_LIMIT = '75mb';

// invariant(security): web pages being turned into text at once, and how long one waits for a turn.
export const PAGE_READ_SLOTS = 2;
// invariant(security): a queued page read gives up rather than pile up.
export const PAGE_READ_MAX_WAIT_MS = 30_000;
