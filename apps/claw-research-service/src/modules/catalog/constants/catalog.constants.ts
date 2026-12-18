/** The source catalogue (Deep research, ADR-307): admin routes, field bounds and the seed line format. */

export const CATALOG_ADMIN_ROUTE = 'research/catalog/sources';
export const CATALOG_INTERNAL_ROUTE = 'internal/research/catalog';

// invariant(contract): the page sizes the admin tables of this product offer (10, 20, 25, 50, 100); not a tuning knob.
export const CATALOG_PAGE_SIZES: readonly number[] = [10, 20, 25, 50, 100];
export const CATALOG_DEFAULT_PAGE_SIZE = 25;

export const CATALOG_NAME_MAX_LENGTH = 120;
export const CATALOG_URL_MAX_LENGTH = 2048;
export const CATALOG_OWNERSHIP_SOURCE_MAX_LENGTH = 500;
export const CATALOG_SEARCH_MAX_LENGTH = 100;
// invariant(wire): bounds of one row's country and language lists on the API; a site that serves more is split by hand.
export const CATALOG_MAX_COUNTRIES = 60;
// invariant(wire): the language list bound of one row on the API.
export const CATALOG_MAX_LANGUAGES = 20;
// invariant(security): the most rows one admin import call carries; a larger run is sent in several calls.
export const CATALOG_IMPORT_MAX_ROWS = 500;
export const CATALOG_IMPORT_REASON_MAX_LENGTH = 300;
// invariant(security): file-service's scan endpoint takes at most 15,000,000 decoded bytes; a larger import is refused, never skipped.
export const CATALOG_IMPORT_SCAN_MAX_BYTES = 15_000_000;
// invariant(security): a fixed generic name and a JSON type are all the scanner is told, never anything from the request.
export const CATALOG_IMPORT_SCAN_FILENAME = 'catalog-probes.json';
export const CATALOG_IMPORT_SCAN_MIME_TYPE = 'application/json';
// invariant(provider-limit): file-service's scan answers well inside this; a scanner that does not is 'no verdict' and the import is refused.
export const CATALOG_IMPORT_SCAN_TIMEOUT_MS = 30_000;
export const CATALOG_IMPORT_URL_MAX_LENGTH = 2048;

/** ISO 3166-1 alpha-2, plus the user-assigned codes used for regions and the whole world. */
export const CATALOG_COUNTRY_CODE_PATTERN = /^[A-Z]{2}$/u;
export const CATALOG_LANGUAGE_CODE_PATTERN = /^[a-z]{2,3}$/u;
/** `ZZ` = worldwide. `XA`, `XF`, `XE`, `XS`, `XM` = Arab world, Africa, Europe, Asia, the Americas (pan-regional outlets). */
export const CATALOG_WORLD_CODE = 'ZZ';
export const CATALOG_REGION_CODES: readonly string[] = ['XA', 'XF', 'XE', 'XS', 'XM'];

/** Seed lines: `CC[,CC]|lang[,lang]|TYPE|domain[,domain]` (see skills/add-a-source-to-the-research-catalog.md). */
export const CATALOG_SEED_FIELD_SEPARATOR = '|';
export const CATALOG_SEED_LIST_SEPARATOR = ',';
// invariant(db-column): rows per insert statement, kept under the database bind-parameter limit.
export const CATALOG_SEED_INSERT_BATCH = 500;

/** Where each reader looks. Fixed paths only: nothing a page says can name another host. */
export const CATALOG_FEED_GUESS_PATHS: readonly string[] = [
  '/feed',
  '/feed/',
  '/rss',
  '/rss.xml',
  '/atom.xml',
  '/index.xml',
  '/feeds/posts/default',
];
export const CATALOG_NEWS_SITEMAP_PATHS: readonly string[] = [
  '/news-sitemap.xml',
  '/sitemap-news.xml',
  '/sitemap_news.xml',
  '/sitemap.xml',
];
export const CATALOG_WORDPRESS_POSTS_PATH =
  '/wp-json/wp/v2/posts?_fields=link,title,date,excerpt&per_page=10';
export const CATALOG_DISCOURSE_LATEST_PATH = '/latest.json?no_definitions=true';
export const CATALOG_NODEINFO_PATH = '/.well-known/nodeinfo';
export const CATALOG_MASTODON_TIMELINE_PATH = '/api/v1/timelines/public?local=true&limit=20';
export const CATALOG_ATPROTO_HOST = 'public.api.bsky.app';
export const CATALOG_ATPROTO_FEED_PATH = '/xrpc/app.bsky.feed.getAuthorFeed';
// invariant(security): a sitemap index may point at sitemap indexes only this deep, so a loop cannot run forever.
export const CATALOG_MAX_SITEMAP_DEPTH = 2;
// invariant(security): the most JSON-LD nodes one page may make the reader visit.
export const CATALOG_JSON_LD_WALK_BUDGET = 2000;
// invariant(security): a feed item address longer than this is not a link, it is an attack on a parser.
export const CATALOG_ITEM_URL_MAX_LENGTH = 2048;
export const CATALOG_ITEM_TITLE_MAX_LENGTH = 300;
export const CATALOG_ITEM_SUMMARY_MAX_LENGTH = 500;
// invariant(security): XML nesting is never followed deeper than this; the hand-written readers also refuse a DOCTYPE.
export const CATALOG_XML_MAX_DEPTH = 64;
export const CATALOG_PROBE_SOURCE_USER = 'catalog-probe';
export const CATALOG_PROBE_REASON_MAX_LENGTH = 300;
export const CATALOG_PROBE_VANTAGE = 'product-fetch';
export const CATALOG_AUDIT_CONTEXT = 'ResearchCatalogAudit';
export const CATALOG_AUDIT_SERVICE_NAME = 'research-service';
export const CATALOG_PROBE_HISTORY_TAKE = 20;
// invariant(security): how many sites one candidate read asks at the same time; never an admin-raised burst.
export const CATALOG_CANDIDATE_CONCURRENCY = 4;
// invariant(security): a candidate read tries the saved feed and one more address, never the full discovery walk.
export const CATALOG_CANDIDATE_ATTEMPTS = 2;
// invariant(contract): from this status a fetched page is an error page, not content.
export const CATALOG_HTTP_ERROR_FLOOR = 400;

/** Catalogue-wide probe runs (2026-12-18): admin routes and the fixed edges of the run. */
export const CATALOG_PROBE_RUN_ROUTE = 'research/catalog/probe-runs';
export const CATALOG_PROBE_RUN_HISTORY_TAKE = 10;
export const CATALOG_PROBE_RUN_ERROR_MAX_LENGTH = 300;
// invariant(wire): a run's lease is its worst batch (every site at its timeout) plus this margin, then another worker may take it over.
export const CATALOG_PROBE_RUN_LEASE_MARGIN_SECONDS = 30;
// invariant(math): milliseconds per second, for turning the timeout setting into a wait.
export const CATALOG_PROBE_MS_PER_SECOND = 1000;

/** The admin block list of domains no reader may read (removal requests). */
export const CATALOG_BLOCK_ROUTE = 'research/reading-blocks';
export const CATALOG_BLOCK_REASON_MAX_LENGTH = 200;
export const CATALOG_BLOCK_REFERENCE_MAX_LENGTH = 200;
// invariant(security): bounds the in-memory list every fetch checks, so a runaway list cannot slow every read.
export const CATALOG_BLOCK_MAX_ROWS = 5000;
// invariant(wire): how often every process re-reads the block list, so a block made on one container reaches the others within this time.
export const CATALOG_BLOCK_REFRESH_MS = 30_000;
