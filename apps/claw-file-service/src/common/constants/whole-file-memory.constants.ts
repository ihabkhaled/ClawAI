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
