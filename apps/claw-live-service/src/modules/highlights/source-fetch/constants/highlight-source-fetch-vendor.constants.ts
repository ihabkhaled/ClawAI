// What the paid fetch service's answers must look like to be used (ADR-302). Each value is the vendor's
// contract as measured on 2026-12-13: a different vendor means a code change, never a setting.

/** Injection token of the vendor's origin. Only a spec replaces it: no env var, no admin field. */
export const HIGHLIGHT_SOURCE_FETCH_ORIGIN = Symbol('HIGHLIGHT_SOURCE_FETCH_ORIGIN');

/** The vendor's own file hosts: a download link is used only on one of these (or a subdomain). */
// invariant(provider-limit): the actor serves files from its own signed-link host; a link anywhere else is refused.
// `dlsrv.online` is where `api.fastsaver.io` sends some formats with a 307 (360p, measured on production 2026-12-13).
export const HIGHLIGHT_SOURCE_FETCH_LINK_HOST_SUFFIXES: readonly string[] = [
  'syrax.fastsaver.io',
  'fastsaver.io',
  'dlsrv.online',
];

/** The file extensions a link may name; anything else is not a video container we scan. */
// invariant(provider-limit): the actor names its file `<title> (<quality>, <codec>).<ext>`.
export const HIGHLIGHT_SOURCE_FETCH_EXTENSIONS: ReadonlySet<string> = new Set([
  'mp4',
  'webm',
  'mkv',
  'mov',
]);

/** The only port a vendor link may use besides the https default. */
// invariant(provider-limit): the signed link is plain https on 443.
export const HIGHLIGHT_SOURCE_FETCH_LINK_PORT = '443';
/** A signed link is long but never this long. */
// invariant(provider-limit): longer than any signed link seen, short enough to refuse a pasted document.
export const HIGHLIGHT_SOURCE_FETCH_LINK_MAX_CHARS = 2048;

/** The vendor's answer is read up to this many bytes; a longer one is not parsed. */
// invariant(provider-limit): one dataset item is a few KiB; the facts item with every format is well under this.
export const HIGHLIGHT_SOURCE_FETCH_MAX_BODY_BYTES = 2 * 1024 * 1024;

/** The actor's own run limit is the caller's wait minus this margin, never below the floor. */
// invariant(provider-limit): the actor must give up before our own timer does, so its run is not billed for nothing.
export const HIGHLIGHT_SOURCE_FETCH_ACTOR_MARGIN_SECONDS = 5;
// invariant(provider-limit): the shortest run the vendor's own cold start still finishes in.
export const HIGHLIGHT_SOURCE_FETCH_ACTOR_MIN_SECONDS = 20;

/** The vendor's limits answer (monthly usage and cap in USD). */
// invariant(provider-limit): path of the account's usage limits.
export const HIGHLIGHT_SOURCE_FETCH_LIMITS_PATH = '/v2/users/me/limits';

/** The watch address handed to the vendor: built from the video id, never from the user's text. */
// invariant(provider-limit): the actors take a plain watch address.
export const HIGHLIGHT_SOURCE_FETCH_WATCH_BASE = 'https://www.youtube.com/watch?v=';

/** HTTP statuses the client maps. */
// invariant(provider-limit): the vendor's documented auth and throttle statuses.
export const HIGHLIGHT_SOURCE_FETCH_REJECTED_STATUSES: ReadonlySet<number> = new Set([401, 403]);
export const HIGHLIGHT_SOURCE_FETCH_THROTTLED_STATUS = 429;
export const HIGHLIGHT_SOURCE_FETCH_SERVER_ERROR_FROM = 500;
export const HIGHLIGHT_SOURCE_FETCH_OK_STATUSES: ReadonlySet<number> = new Set([200, 201]);

/** Text limits of what is read from an answer. */
// invariant(provider-limit): longer than any real value, short enough to refuse junk.
export const HIGHLIGHT_SOURCE_FETCH_ID_MAX_CHARS = 64;
export const HIGHLIGHT_SOURCE_FETCH_TITLE_RAW_MAX_CHARS = 20_000;
export const HIGHLIGHT_SOURCE_FETCH_FILENAME_MAX_CHARS = 1024;
export const HIGHLIGHT_SOURCE_FETCH_PLAN_MAX_CHARS = 64;

/** Unit conversions of the vendor's numbers. */
// invariant(unit): seconds to milliseconds, and the 4-decimal rounding of a USD figure shown to an admin.
export const HIGHLIGHT_SOURCE_FETCH_MS_PER_SECOND = 1000;
export const HIGHLIGHT_SOURCE_FETCH_USD_ROUNDING = 10_000;

/** The actor's last run, read only when its answer held nothing but `noResults` placeholders. */
// invariant(provider-limit): the vendor's path of an actor's newest run; reading it costs nothing.
export const HIGHLIGHT_SOURCE_FETCH_LAST_RUN_PATH = '/v2/acts/{actor}/runs/last';
/** The key of the placeholder items an actor returns instead of an answer. */
// invariant(provider-limit): measured on 2026-12-25: ten `{ "noResults": "True" }` items, still billed.
export const HIGHLIGHT_SOURCE_FETCH_EMPTY_ITEM_KEY = 'noResults';
/** The run status of an actor that refuses the account's plan. */
// invariant(provider-limit): the vendor's own status text, measured on 2026-12-25.
export const HIGHLIGHT_SOURCE_FETCH_PLAN_LIMIT_STATUS = /paid plan|monthly run limit/iu;
