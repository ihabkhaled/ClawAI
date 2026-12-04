// How long each step may take. chat-service gives up after 30 s (describe) and 240 s (fetch), so
// both overall limits sit under those.

export const MEDIA_LINK_DESCRIBE_TIMEOUT_MS = 27_000;
export const MEDIA_LINK_PROBE_TIMEOUT_MS = 20_000;
/**
 * One caption attempt, and how many: a slow or empty one is asked once more. Both live inside the
 * describe deadline, which cuts whatever is left of them. A platform's refusal is not asked again.
 */
export const MEDIA_LINK_CAPTIONS_TIMEOUT_MS = 12_000;
export const MEDIA_LINK_CAPTIONS_ATTEMPTS = 2;

export const MEDIA_LINK_FETCH_TIMEOUT_MS = 220_000;
export const MEDIA_LINK_FETCH_PROBE_TIMEOUT_MS = 30_000;
export const MEDIA_LINK_DOWNLOAD_TIMEOUT_MS = 150_000;
export const MEDIA_LINK_MERGE_TIMEOUT_MS = 60_000;
/**
 * Storing starts the paid video pipeline: it is not started with less than this left, so the answer
 * can still arrive.
 */
export const MEDIA_LINK_STORE_TIMEOUT_MS = 60_000;
export const MEDIA_LINK_DELETE_TIMEOUT_MS = 15_000;

/** A busy scanner is asked again; no verdict at the end is a refusal. */
export const MEDIA_LINK_SCAN_ATTEMPTS = 3;
export const MEDIA_LINK_SCAN_RETRY_MS = 10_000;

/** How long a request waits for a free slot on this replica. */
export const MEDIA_LINK_SLOT_WAIT_MS = 5000;
export const MEDIA_LINK_SLOT_POLL_MS = 20;
