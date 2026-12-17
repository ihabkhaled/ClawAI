import { FreeSourceId } from '../enums/free-source-id.enum';

/**
 * Exact hosts a free source may be called on, https only, no port, no redirect. Every request is checked against this
 * list before it is sent (and then by the shared SSRF guard with a DNS-pinned connection).
 */
export const GDELT_HOST = 'api.gdeltproject.org';
export const GDELT_DOC_URL = `https://${GDELT_HOST}/api/v2/doc/doc`;
export const MARGINALIA_HOST = 'api2.marginalia-search.com';
export const MARGINALIA_SEARCH_URL = `https://${MARGINALIA_HOST}/search`;
export const COMMON_CRAWL_HOST = 'index.commoncrawl.org';
export const COMMON_CRAWL_COLLECTIONS_URL = `https://${COMMON_CRAWL_HOST}/collinfo.json`;
export const WAYBACK_HOST = 'web.archive.org';
export const WAYBACK_CDX_URL = `https://${WAYBACK_HOST}/cdx/search/cdx`;

export const FREE_SOURCE_HOSTS: ReadonlyMap<FreeSourceId, ReadonlySet<string>> = new Map([
  [FreeSourceId.GDELT, new Set([GDELT_HOST])],
  [FreeSourceId.MARGINALIA, new Set([MARGINALIA_HOST])],
  [FreeSourceId.COMMON_CRAWL, new Set([COMMON_CRAWL_HOST])],
  [FreeSourceId.WAYBACK, new Set([WAYBACK_HOST])],
]);

/** The `providerKind` stamped on a hit, so the fair selector and the coverage note see where it came from. */
export const FREE_SOURCE_KIND_PREFIX = 'FREE:';

// invariant(wire): the shape of a Common Crawl index endpoint name; anything else from collinfo.json is ignored.
export const COMMON_CRAWL_CDX_PATH = /^\/CC-MAIN-\d{4}-\d{2}-index$/u;
// invariant(wire): the Common Crawl list of indexes changes about once a month; an hour keeps the call count small.
export const COMMON_CRAWL_COLLECTIONS_TTL_MS = 3_600_000;
// invariant(security): the most characters of one title or snippet kept from a free source reply.
export const FREE_SOURCE_TITLE_MAX_CHARS = 300;
export const FREE_SOURCE_SNIPPET_MAX_CHARS = 600;
// invariant(security): the longest address kept from a free source reply.
export const FREE_SOURCE_URL_MAX_CHARS = 2000;
// invariant(security): the most hits one reply may hold before the rest is dropped, whatever the setting says.
export const FREE_SOURCE_HARD_MAX_HITS = 100;
// invariant(security): words taken from a topic for an address filter (letters and digits only, so no pattern can be injected).
export const FREE_SOURCE_URL_WORDS_MAX = 3;
export const FREE_SOURCE_URL_WORD_MIN_CHARS = 4;
export const FREE_SOURCE_URL_WORD_MAX_CHARS = 24;

/** GDELT language names by ISO 639-1 code (GDELT filters by the language's English name). */
export const GDELT_LANGUAGE_NAMES: ReadonlyMap<string, string> = new Map([
  ['ar', 'arabic'],
  ['bn', 'bengali'],
  ['bg', 'bulgarian'],
  ['zh', 'chinese'],
  ['cs', 'czech'],
  ['da', 'danish'],
  ['nl', 'dutch'],
  ['en', 'english'],
  ['fa', 'persian'],
  ['fi', 'finnish'],
  ['fr', 'french'],
  ['de', 'german'],
  ['el', 'greek'],
  ['he', 'hebrew'],
  ['hi', 'hindi'],
  ['hu', 'hungarian'],
  ['id', 'indonesian'],
  ['it', 'italian'],
  ['ja', 'japanese'],
  ['ko', 'korean'],
  ['ms', 'malay'],
  ['no', 'norwegian'],
  ['pl', 'polish'],
  ['pt', 'portuguese'],
  ['ro', 'romanian'],
  ['ru', 'russian'],
  ['es', 'spanish'],
  ['sv', 'swedish'],
  ['th', 'thai'],
  ['tr', 'turkish'],
  ['uk', 'ukrainian'],
  ['ur', 'urdu'],
  ['vi', 'vietnamese'],
]);

/** The same list the other way round: GDELT's language name to the ISO 639-1 code. */
export const GDELT_LANGUAGE_CODES_BY_NAME: ReadonlyMap<string, string> = new Map(
  [...GDELT_LANGUAGE_NAMES].map(([code, name]) => [name, code]),
);

// invariant(wire): HTTP 429 Too Many Requests (RFC 6585).
export const HTTP_TOO_MANY_REQUESTS = 429;
// invariant(wire): a Wayback timestamp starts with the day as YYYYMMDD.
export const WAYBACK_DAY_CHARS = 8;
// invariant(security): GDELT query shape, so a topic can never carry an operator of its own.
export const GDELT_TOKENS_MAX = 6;
// invariant(security): a topic of at most this many words is sent to GDELT as one quoted phrase.
export const GDELT_PHRASE_TOKENS_MAX = 3;
// invariant(security): a longer topic is cut to this many words, ANDed.
export const GDELT_AND_TOKENS_MAX = 4;
// invariant(security): words shorter than this are not sent to GDELT.
export const GDELT_TOKEN_MIN_CHARS = 2;
// invariant(security): a language tag kept from a reply is two or three letters, nothing else.
export const FREE_SOURCE_LANGUAGE_TAG = /^[a-z]{2,3}$/u;
// invariant(wire): English names of countries, for the `sourcecountry:` filter.
export const GDELT_REGION_NAMES = new Intl.DisplayNames(['en'], { type: 'region' });
