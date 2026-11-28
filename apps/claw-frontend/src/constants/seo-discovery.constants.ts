export const SITEMAP_URL_CHUNK_SIZE = 40_000;
export const DISCOVERY_CACHE_CONTROL =
  'public, max-age=0, s-maxage=900, stale-while-revalidate=3600';
export const RSS_CACHE_CONTROL = 'public, max-age=0, s-maxage=300, stale-while-revalidate=900';
export const DEGRADED_RSS_CACHE_CONTROL =
  'public, max-age=0, s-maxage=30, stale-while-revalidate=60';
export const DISCOVERY_RETRY_AFTER_SECONDS = 30;
/**
 * Ceiling on items in the global `/rss.xml`.
 *
 * That feed carries every locale at once: 13 locales of feed-eligible registry
 * pages, plus up to 100 public chats each.
 *
 * The arithmetic, which is what goes stale — this comment previously said "16
 * pages" against a real surface of 28, then "2,000 is comfortably above 2x a
 * ~76-page-per-locale surface" against a surface that has since grown to 82
 * feed-eligible pages per locale (988 -> 1,066 total, crossing the tripwire's
 * half-ceiling margin in `rss-global-max-items-ceiling.test.ts` when the
 * `/model-fit` cluster — one hub + 5 task pages, all PUBLISHABLE — landed
 * 2026-09-09):
 *
 *   pages = 13 locales x (feed-eligible pages)   <- bounded by the registry
 *   chats = 13 locales x <= 100                  <- up to 1,300, the unbounded half
 *
 * Raised 2,000 -> 3,000 so the tripwire's "half the ceiling" margin (1,500)
 * clears today's 1,066 with real headroom for the next cluster or two, rather
 * than raising it to the bare minimum that goes green today.
 *
 * Raised 3,000 -> 4,000 on 2026-09-26 when the eleven flagship /features pages
 * took pages to 1,573 (121 x 13); half the new ceiling (2,000) keeps the same
 * kind of headroom, and pages + the 1,300 chat maximum still fit in full.
 *
 * `buildGlobalRssResponse` takes ALL pages first and lets chats fill whatever
 * remains, so this cap can only ever truncate chats. It used to sort the merged
 * list by date and slice, which put every chat (live timestamps) ahead of every
 * page (fixed review dates) and silently dropped pages instead — the durable,
 * indexable half of the feed. `app/__tests__/rss.test.ts` pins the ordering
 * directly against document order, not against a mocked cap.
 *
 * The per-locale feeds stay the place to read one language in full.
 */
export const RSS_GLOBAL_MAX_ITEMS = 4000;

export const XML_CONTENT_TYPE = 'application/xml; charset=utf-8';
export const PLAIN_TEXT_CONTENT_TYPE = 'text/plain; charset=utf-8';
export const XSL_CONTENT_TYPE = 'text/xsl; charset=utf-8';

/** Stylesheet that renders the discovery XML as a readable table in a browser. */
export const DISCOVERY_STYLESHEET_PATH = '/discovery.xsl';
export const RSS_CONTENT_TYPE = 'application/rss+xml; charset=utf-8';
export const XML_INVALID_CONTROL_PATTERN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/gu;
/** RFC 9116 asks that Expires be less than a year ahead; it is rebuilt on every request. */
export const SECURITY_TXT_VALIDITY_DAYS = 180;
/** Languages a security report is read in. */
export const SECURITY_TXT_LANGUAGES = 'en, ar';
