import { PlatformApiKind } from '../../../generated/prisma';

/**
 * Official-API platform adapters (research engine B3). Every request goes to a
 * host on this fixed list, checked before the request is sent and again on
 * every redirect hop. No secret and no contact address is ever sent.
 */
export const PLATFORM_API_FIXED_HOSTS: ReadonlySet<string> = new Set([
  'api.openalex.org',
  'api.semanticscholar.org',
  'eutils.ncbi.nlm.nih.gov',
  'api.crossref.org',
  'export.arxiv.org',
  'api.stackexchange.com',
  // Open social search (Deep research): Bluesky's AppView host that answers keyword search without a sign-in. The
  // other host, public.api.bsky.app, answers 403 to searchPosts and is used only for reading one thread.
  'api.bsky.app',
  'hn.algolia.com',
  'api.github.com',
  // Platform content adapters (ADR-271): documented public oEmbed endpoints and the Wayback lookup.
  'www.youtube.com',
  'vimeo.com',
  'www.dailymotion.com',
  'www.tiktok.com',
  'www.pinterest.com',
  'soundcloud.com',
  'open.spotify.com',
  'www.flickr.com',
  'giphy.com',
  'publish.x.com',
  'www.tumblr.com',
  'archive.org',
  'web.archive.org',
  // Platform content adapters (ADR-275): public reads only, one exact host each.
  'anchor.fm',
  'api.bilibili.com',
  'api.dailymotion.com',
  'api.steampowered.com',
  'arstechnica.com',
  'clips.twitch.tv',
  'commons.wikimedia.org',
  'dev.to',
  'discord.com',
  'fb.watch',
  'feeds.megaphone.fm',
  'fosstodon.org',
  'gitlab.com',
  'gql.hashnode.com',
  'hachyderm.io',
  'hacker-news.firebaseio.com',
  'imgur.com',
  'infosec.exchange',
  'itunes.apple.com',
  'kick.com',
  'lobste.rs',
  'mastodon.online',
  'mastodon.social',
  'medium.com',
  'mstdn.social',
  'odysee.com',
  'public-api.wordpress.com',
  'public.api.bsky.app',
  'rumble.com',
  'rutube.ru',
  'store.steampowered.com',
  't.me',
  'unsplash.com',
  'www.bbc.com',
  'www.epicgames.com',
  'www.facebook.com',
  'www.fortnite.com',
  'www.goodreads.com',
  'www.imdb.com',
  'www.instagram.com',
  'www.linkedin.com',
  'www.quora.com',
  'www.reddit.com',
  'www.threads.com',
  'www.threads.net',
  'www.twitch.tv',
  // Lemmy post reader: the named instances whose public API answered without a sign-in (2026-12-17). Instances are
  // reached for SEARCH through the platform rows' own domains (data), never through this list.
  'beehaw.org',
  'feddit.org',
  'lemmy.ca',
  'lemmy.ml',
  'lemmy.world',
  'programming.dev',
  'sh.itjust.works',
  // Published caption files (ADR-288).
  'captions.vimeo.com',
  'pic.rtbcdn.ru',
  'player.vimeo.com',
  'static1.dmcdn.net',
  'static2.dmcdn.net',
  'substackcdn.com',
  'video.bsky.app',
]);

/**
 * Per-author hosts (`<one label>.<apex>`): a newsletter, a blog. Exactly one label in front of the apex, never the
 * apex itself and never a deeper name, so `evilsubstack.com` and `a.b.tumblr.com` stay refused.
 */
export const PLATFORM_API_SUFFIX_APEXES: readonly string[] = [
  'substack.com',
  'tumblr.com',
  'blogspot.com',
];

/** Wikipedia language editions: `<2-3 lower-case letters>.wikipedia.org`, nothing else. */
export const PLATFORM_WIKIPEDIA_HOST_PATTERN = /^[a-z]{2,3}\.wikipedia\.org$/u;

/** Largest API response body read, in bytes. */
export const PLATFORM_API_MAX_BYTES = 1024 * 1024;
/** Redirect hops followed (each one allow-listed and SSRF-checked). */
export const PLATFORM_API_MAX_REDIRECTS = 2;
/** Longest snippet kept per result, in characters, after markup is stripped. */
export const PLATFORM_SNIPPET_MAX_CHARS = 1_000;
/** Longest raw text field ever scanned for markup (bounded work per field). */
export const PLATFORM_FIELD_MAX_CHARS = 20_000;
/** Most words rebuilt from an OpenAlex inverted abstract index. */
export const PLATFORM_OPENALEX_MAX_ABSTRACT_WORDS = 400;
/** Most results asked of any API in one call. */
export const PLATFORM_API_MAX_RESULTS = 20;

export const OPENALEX_WORKS_URL = 'https://api.openalex.org/works';
export const OPENALEX_SELECT_FIELDS =
  'id,doi,display_name,publication_date,abstract_inverted_index,primary_location';
export const SEMANTIC_SCHOLAR_SEARCH_URL = 'https://api.semanticscholar.org/graph/v1/paper/search';
export const SEMANTIC_SCHOLAR_FIELDS = 'title,url,abstract,year,venue,externalIds';
export const SEMANTIC_SCHOLAR_PAPER_URL = 'https://www.semanticscholar.org/paper/';
export const PUBMED_ESEARCH_URL = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi';
export const PUBMED_ESUMMARY_URL = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi';
export const PUBMED_ARTICLE_URL = 'https://pubmed.ncbi.nlm.nih.gov/';
export const PUBMED_ID_PATTERN = /^\d{1,12}$/u;
export const CROSSREF_WORKS_URL = 'https://api.crossref.org/works';
export const CROSSREF_SELECT_FIELDS = 'DOI,title,URL,abstract,published,container-title';
export const ARXIV_QUERY_URL = 'https://export.arxiv.org/api/query';
/** Most `<entry>` blocks scanned in one arXiv Atom feed. */
export const ARXIV_MAX_ENTRIES = 50;
export const STACK_EXCHANGE_SEARCH_URL = 'https://api.stackexchange.com/2.3/search/advanced';
export const STACK_EXCHANGE_SITE = 'stackoverflow';
export const HN_ALGOLIA_SEARCH_URL = 'https://hn.algolia.com/api/v1/search';
export const HN_ITEM_URL = 'https://news.ycombinator.com/item?id=';
export const HN_OBJECT_ID_PATTERN = /^\d{1,12}$/u;
export const GITHUB_REPO_SEARCH_URL = 'https://api.github.com/search/repositories';
export const GITHUB_ACCEPT = 'application/vnd.github+json';
/** `https://{lang}.wikipedia.org` — `{lang}` is validated before it is used. */
export const WIKIPEDIA_API_PATH = '/w/api.php';
export const WIKIPEDIA_ARTICLE_PATH = '/wiki/';

/**
 * Rows only a Deep research JOB may use (2026-12-18). A normal chat research run must not change when these rows are
 * deployed, so `PlatformSearchService.loadEnabled` (the chat run's registry read) leaves them out; a job reads the
 * registry directly. By API kind (an admin's own Mastodon or Lemmy instance row is job-only too) and by slug.
 */
export const PLATFORM_JOB_ONLY_API_KINDS: ReadonlySet<PlatformApiKind> = new Set([
  PlatformApiKind.BLUESKY_SEARCH,
  PlatformApiKind.MASTODON_TAG,
  PlatformApiKind.LEMMY_SEARCH,
]);
export const PLATFORM_JOB_ONLY_SLUGS: ReadonlySet<string> = new Set(['telegram']);

/** Bluesky `app.bsky.feed.searchPosts` (no sign-in on this host, 2026-12-17; a closed door here is a failed call). */
export const BLUESKY_SEARCH_URL = 'https://api.bsky.app/xrpc/app.bsky.feed.searchPosts';
export const BLUESKY_POST_URL = 'https://bsky.app/profile/';
/** A Bluesky handle as the API sends it (a domain name) or a DID; anything else is skipped, never put in a link. */
export const BLUESKY_HANDLE_PATTERN =
  /^(?:did:(?:plc|web):[a-z0-9._:%-]{1,200}|[a-z0-9][a-z0-9.-]{0,252})$/iu;
export const BLUESKY_RKEY_PATTERN = /^[a-z0-9]{8,20}$/iu;
export const BLUESKY_AT_URI_PATTERN =
  /^at:\/\/[^/\s]{1,260}\/app\.bsky\.feed\.post\/([a-z0-9]{8,20})$/iu;
/** Mastodon public hashtag timeline, on the instance a row names. `/api/v2/search` answers no statuses without a token. */
export const MASTODON_TAG_TIMELINE_PATH = '/api/v1/timelines/tag/';
/** A hashtag the adapter will send: letters, digits and marks only (Mastodon's own rule), cut to this length. */
export const MASTODON_TAG_MAX_LENGTH = 50;
/** invariant(security): at most this many tag requests per call; one platform row must stay one cheap, bounded call. */
export const MASTODON_MAX_TAGS_PER_CALL = 2;
/** Characters of a post's own text that open its title (a post has no title field). */
export const PLATFORM_SOCIAL_TITLE_MAX_CHARS = 110;
/** Everything but letters, digits, marks and underscore leaves a hashtag. */
export const MASTODON_NOT_TAG_CHAR = /[^\p{L}\p{N}\p{M}_]/gu;
/** Lemmy `GET /api/v3/search` (post search, public on the instance a row names). */
export const LEMMY_SEARCH_PATH = '/api/v3/search';
export const LEMMY_POST_PATH_PREFIX = '/post/';

export const PLATFORM_ACCEPT_JSON = 'application/json';
export const PLATFORM_ACCEPT_ATOM = 'application/atom+xml';

/** The pseudo provider kind a platform result carries: `PLATFORM:<slug>`. */
export const PLATFORM_PROVIDER_KIND_PREFIX = 'PLATFORM:';

/** The sample query `POST /research/platforms/:id/test` runs when none is given. */
export const PLATFORM_TEST_DEFAULT_QUERY = 'machine learning';

/** Common HTML entities decoded in API snippets (the rest are left as text). */
export const PLATFORM_HTML_ENTITIES: ReadonlyMap<string, string> = new Map([
  ['&amp;', '&'],
  ['&lt;', '<'],
  ['&gt;', '>'],
  ['&quot;', '"'],
  ['&#39;', "'"],
  ['&#x27;', "'"],
  ['&apos;', "'"],
  ['&nbsp;', ' '],
]);

/**
 * GitHub and Stack Overflow search match EVERY word of a query, so a question-shaped query finds nothing (measured
 * 2026-11-28: "Rust vs Go backend services 2026 community opinions benchmarks" returned 0 on both). Their query is
 * cut to its first keywords: filler words and bare years dropped.
 */
export const PLATFORM_KEYWORD_QUERY_MAX_TERMS = 4;
export const PLATFORM_KEYWORD_STOPWORDS: ReadonlySet<string> = new Set([
  'a',
  'about',
  'an',
  'and',
  'are',
  'as',
  'at',
  'be',
  'best',
  'between',
  'by',
  'can',
  'compare',
  'comparison',
  'do',
  'does',
  'for',
  'from',
  'how',
  'in',
  'include',
  'is',
  'it',
  'latest',
  'of',
  'on',
  'or',
  'saying',
  'should',
  'that',
  'the',
  'their',
  'to',
  'versus',
  'vs',
  'what',
  'which',
  'who',
  'why',
  'with',
]);
