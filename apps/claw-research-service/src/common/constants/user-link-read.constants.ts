/**
 * Reading ONE link the user asked for (ADR-121 addendum 5): robots.txt does not refuse it, so a
 * per-site speed limit does the protecting instead. Counted in Redis, across every replica and user.
 */
export const USER_LINK_HOST_MAX_READS = 10;
export const USER_LINK_HOST_WINDOW_MS = 10_000;
/** The longest one read waits for its site's turn before it is answered "busy". */
export const USER_LINK_HOST_MAX_WAIT_MS = 5000;
export const USER_LINK_HOST_MIN_PAUSE_MS = 50;
export const USER_LINK_HOST_REDIS_TIMEOUT_MS = 250;
export const USER_LINK_HOST_KEY_PREFIX = 'research:host-read:';
/** Most addresses one request may name as the user's own (the pasted-link cap). */
export const USER_LINK_MAX_URLS = 6;
/** `RATE_LIMITED` is what the web app already translates as "the site is busy" (13 locales). */
export const USER_LINK_HOST_BUSY_SENTENCE =
  'RATE_LIMITED: ClawAI is reading too many pages from this site right now. Try again in a minute.';
