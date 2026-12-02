/**
 * The public, unauthenticated Highlight plan limits (live-service, ADR-256). The server reads it
 * from `LIVE_SERVICE_URL`; the browser reads it through the API client at `HIGHLIGHT_PLANS_API`.
 */
export const HIGHLIGHT_PLANS_PUBLIC_PATH = '/api/v1/highlights/plans';
export const HIGHLIGHT_PLANS_API = '/highlights/plans';
export const HIGHLIGHT_PLANS_FETCH_TIMEOUT_MS = 5_000;
/** The marketing and pricing pages ask again after this many seconds; never a longer cache. */
export const HIGHLIGHT_PLANS_REVALIDATE_SECONDS = 60;
/** In the browser the comparison is read once per session; the server answer is cached anyway. */
export const HIGHLIGHT_PLANS_CLIENT_STALE_MS = 60_000;
/** The resolution label is a product term, so its digits stay Latin in every language. */
export const HIGHLIGHT_OUTPUT_HEIGHT_SUFFIX = 'p';
export const HIGHLIGHT_SECONDS_PER_MINUTE = 60;
export const HIGHLIGHT_MINUTES_PER_HOUR = 60;
/** Element ids of the in-app limits block: the title names the section, the table is what the toggle controls. */
export const HIGHLIGHT_PLAN_LIMITS_TITLE_ID = 'highlight-plan-limits-title';
export const HIGHLIGHT_PLANS_COMPARED_ID = 'highlight-plans-compared';
