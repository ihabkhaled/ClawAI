import { constants } from 'node:fs';

// The download of a vendor link (ADR-302): the file the paid fetch service names, fetched by the isolated worker
// through the run's own egress guard. Everything here is a security or protocol invariant, not a tunable.

/** Redirects followed after the first request; each is judged again like the first address. */
// invariant(security): a signed vendor link needs none; two allow a CDN hop, never a chain.
export const HIGHLIGHT_FETCH_MAX_REDIRECTS = 2;
export const HIGHLIGHT_FETCH_REDIRECT_STATUSES: ReadonlySet<number> = new Set([
  301, 302, 303, 307, 308,
]);
/** The tunnel to the destination, through the egress guard. */
// invariant(provider-limit): the vendor's host answers in seconds; a longer wait is a dead host and the link is only valid ~5 minutes.
export const HIGHLIGHT_FETCH_CONNECT_TIMEOUT_MS = 15_000;
export const HIGHLIGHT_FETCH_USER_AGENT = 'ClawAI-Highlight/1.0';
/** A stated size is digits only (no sign, no exponent); anything else is ignored and the stream is counted. */
export const HIGHLIGHT_FETCH_SIZE_PATTERN = /^\d{1,19}$/u;
/** The file written inside `download.part-<generation>/` before a finished one is moved out. */
export const HIGHLIGHT_FETCH_WORK_FILE_STEM = 'media';
/** Marks `source.<ext>` as fetched through the vendor, so the length hold applies to it even after a resume. */
export const HIGHLIGHT_FETCH_MARKER_NAME = 'source.vendor';
/**
 * `vendor-incomplete-<height>`: the vendor's file at that picture height stopped early. It outlives the file, so the
 * next ask of this job is one quality lower (the vendor answered the same broken file again, 2026-12-13).
 */
export const HIGHLIGHT_FETCH_INCOMPLETE_MARKER_PREFIX = 'vendor-incomplete-';
/** Progress is reported when it moved this much. */
// invariant(unit): one percent steps are as fine as the job's progress bar shows.
export const HIGHLIGHT_FETCH_PROGRESS_STEP = 0.01;
/** The only port a vendor link is asked on. */
// invariant(wire): https.
export const HIGHLIGHT_FETCH_PORT = 443;
/**
 * A file is only ever created new: an existing path, a link included, is refused instead of followed or truncated.
 * O_NOFOLLOW exists on Linux and macOS; Windows (development) has none and O_EXCL still refuses an existing path.
 */
export const HIGHLIGHT_FETCH_NEW_FILE_FLAGS =
  constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0);
// invariant(unit): owner and group read, as every file of the media volume.
export const HIGHLIGHT_FETCH_NEW_FILE_MODE = 0o640;
