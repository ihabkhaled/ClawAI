/** Rows per stream in one feed answer. The watchdog asks again from the returned cursor until it is drained. */
export const ACTIVITY_FEED_DEFAULT_LIMIT = 200;
export const ACTIVITY_FEED_MAX_LIMIT = 500;
/** A user-chosen server name is shown to the watchdog operator, never longer than this. */
export const ACTIVITY_FEED_NAME_MAX = 80;
/** Hex characters kept from the SHA-256 of a user id: enough to correlate, not enough to look up. */
export const ACTIVITY_FEED_USER_HASH_LENGTH = 16;
export const ACTIVITY_FEED_CACHE_CONTROL = 'private, no-store';
export const ACTIVITY_FEED_TRANSPORT = 'streamable-http';
