/** Most plugins one message may mention (chat-service enforces the same cap). */
export const INTERNAL_RESOLVE_REFS_MAX = 5;

/** What chat-service reads from `limits` when no admin value is stored. */
export const RESOLVE_NOTICE_NO_TOOLS = 'PLUGIN_NO_TOOLS';

/** Most characters of one plugin's description that go into the system block. */
export const RESOLVE_SYSTEM_BLOCK_DESCRIPTION_MAX = 300;

// invariant(wire): an install whose tools were not listed yet is listed at most once per this long, so a platform that lists nothing is not asked on every message.
export const RESOLVE_LISTING_RETRY_MS = 60_000;
// invariant(wire): the one listing a turn may wait for, so a slow platform delays an answer by at most this.
export const RESOLVE_LISTING_TIMEOUT_MS = 8_000;
// invariant(security): the most installs remembered for the retry pause; the oldest is forgotten first.
export const RESOLVE_LISTING_MEMORY_MAX = 500;
