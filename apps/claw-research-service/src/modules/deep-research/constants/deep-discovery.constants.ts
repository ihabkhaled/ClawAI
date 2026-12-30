import { FetchStrategyKind, ResearchSourceType } from '../../../generated/prisma';
import { DeepJobReadFailure } from '../enums/deep-job-read-failure.enum';

// invariant(security): the most pages one job may ever read, whatever an admin saves; a runaway size setting cannot take the worker down.
export const DEEP_JOB_HARD_PAGES = 5000;
// invariant(security): the most result links one job may ever keep; bounds the rows and the memory of one job.
export const DEEP_JOB_HARD_LINKS = 20_000;
// invariant(security): a retry ceiling no setting can pass; a hostile or dead site is never hammered more than this.
export const DEEP_JOB_HARD_READ_RETRIES = 2;
// invariant(math): percent shares are fractions of 100.
export const DEEP_PERCENT = 100;
// invariant(security): a stored engine name or failure label is cut to this, so a vendor reply cannot fill a column.
export const DEEP_JOB_LABEL_MAX_CHARS = 120;
// invariant(security): cap on one resolved article address kept from a news redirect.
export const DEEP_JOB_RESOLVED_URL_MAX_CHARS = 2000;

/** Hosts whose result links are redirects to the real article (news search results). */
export const DEEP_JOB_REDIRECT_HOSTS: ReadonlySet<string> = new Set(['news.google.com']);

/** Fetch strategies run by a third party for us: the page text came through a vendor. */
export const DEEP_JOB_VENDOR_STRATEGIES: ReadonlySet<FetchStrategyKind> = new Set([
  FetchStrategyKind.FIRECRAWL,
  FetchStrategyKind.READER_PROXY,
]);

/** Failures that may pass on a second try; everything else is final at once. */
export const DEEP_JOB_TRANSIENT_FAILURES: ReadonlySet<DeepJobReadFailure> = new Set([
  DeepJobReadFailure.TIMEOUT,
  DeepJobReadFailure.HTTP_ERROR,
  DeepJobReadFailure.OTHER,
]);

/** Failures that mean the page was never attempted (counted as blocked, never as a failure). */
export const DEEP_JOB_BLOCKED_FAILURES: ReadonlySet<DeepJobReadFailure> = new Set([
  DeepJobReadFailure.ROBOTS,
  DeepJobReadFailure.DOMAIN_BLOCKED,
]);

/** Sites whose kind is known from the address alone; the catalogue (when it lands) refines this. First match wins. */
export const DEEP_JOB_HOST_SOURCE_TYPES: ReadonlyArray<readonly [string, ResearchSourceType]> = [
  // First, so the `gov` suffix below cannot claim a PubMed Central article as OFFICIAL.
  ['ncbi.nlm.nih.gov', ResearchSourceType.ACADEMIC],
  ['youtube.com', ResearchSourceType.VIDEO],
  ['youtu.be', ResearchSourceType.VIDEO],
  ['vimeo.com', ResearchSourceType.VIDEO],
  ['reddit.com', ResearchSourceType.FORUM],
  ['stackexchange.com', ResearchSourceType.FORUM],
  ['stackoverflow.com', ResearchSourceType.FORUM],
  ['news.ycombinator.com', ResearchSourceType.FORUM],
  ['x.com', ResearchSourceType.SOCIAL],
  ['twitter.com', ResearchSourceType.SOCIAL],
  ['facebook.com', ResearchSourceType.SOCIAL],
  ['instagram.com', ResearchSourceType.SOCIAL],
  ['linkedin.com', ResearchSourceType.SOCIAL],
  ['tiktok.com', ResearchSourceType.SOCIAL],
  ['t.me', ResearchSourceType.SOCIAL],
  ['arxiv.org', ResearchSourceType.ACADEMIC],
  ['doi.org', ResearchSourceType.ACADEMIC],
  ['pubmed.ncbi.nlm.nih.gov', ResearchSourceType.ACADEMIC],
  ['wikipedia.org', ResearchSourceType.REFERENCE],
  ['medium.com', ResearchSourceType.BLOG],
  ['substack.com', ResearchSourceType.BLOG],
  ['reuters.com', ResearchSourceType.AGENCY],
  ['apnews.com', ResearchSourceType.AGENCY],
  ['gov', ResearchSourceType.OFFICIAL],
  ['gov.uk', ResearchSourceType.OFFICIAL],
  ['europa.eu', ResearchSourceType.OFFICIAL],
  ['un.org', ResearchSourceType.OFFICIAL],
  // International bodies and central banks: official figures, never news, even when a News engine returned them.
  ['imf.org', ResearchSourceType.OFFICIAL],
  ['worldbank.org', ResearchSourceType.OFFICIAL],
  ['albankaldawli.org', ResearchSourceType.OFFICIAL],
  ['oecd.org', ResearchSourceType.OFFICIAL],
  ['who.int', ResearchSourceType.OFFICIAL],
  ['cbe.org.eg', ResearchSourceType.OFFICIAL],
  ['sciencedirect.com', ResearchSourceType.ACADEMIC],
  ['springer.com', ResearchSourceType.ACADEMIC],
  ['nature.com', ResearchSourceType.ACADEMIC],
  ['mdpi.com', ResearchSourceType.ACADEMIC],
  ['wiley.com', ResearchSourceType.ACADEMIC],
  ['tandfonline.com', ResearchSourceType.ACADEMIC],
  ['ieee.org', ResearchSourceType.ACADEMIC],
  ['jstor.org', ResearchSourceType.ACADEMIC],
  ['researchgate.net', ResearchSourceType.ACADEMIC],
  ['semanticscholar.org', ResearchSourceType.ACADEMIC],
  ['ssrn.com', ResearchSourceType.ACADEMIC],
  ['doaj.org', ResearchSourceType.ACADEMIC],
  ['blogspot.com', ResearchSourceType.BLOG],
  ['wordpress.com', ResearchSourceType.BLOG],
];

/**
 * The public suffix of a government, military, university or research body, which says what a site is whatever the
 * search kind that found it. `gov`, `gov.eg`, `gov.uk`, `gob.mx`, `gouv.fr`, `go.jp` and `mil` are official; `edu`,
 * `edu.eg` and `ac.uk` are academic.
 */
export const DEEP_JOB_OFFICIAL_SUFFIX =
  /\.(?:gov|gob|gouv|gub|go|mil)$|\.(?:gov|gob|gouv|gub|go|mil)\.[a-z]{2}$/u;
export const DEEP_JOB_ACADEMIC_SUFFIX = /\.(?:edu|ac)$|\.(?:edu|ac)\.[a-z]{2}$/u;

/** Whole words in a host name that mark a kind of site, used only when nothing better is known. */
export const DEEP_JOB_HOST_NAME_TYPES: ReadonlyArray<readonly [RegExp, ResearchSourceType]> = [
  [/(^|[.-])(stat|stats|statistics|census|centralbank)([.-]|$)/u, ResearchSourceType.OFFICIAL],
  [/(news|herald|tribune|gazette|telegraph|chronicle|dailynews|times)/u, ResearchSourceType.NEWS],
  [/(^|[.-])(blog|blogs)([.-]|$)/u, ResearchSourceType.BLOG],
  [/(^|[.-])(forum|forums|community|discuss)([.-]|$)/u, ResearchSourceType.FORUM],
  [/(^|[.-])(wiki)([.-]|$)/u, ResearchSourceType.REFERENCE],
];

/** When one host got several types in one slice, the more specific kind wins a tie. First is strongest. */
export const DEEP_JOB_TYPE_PRIORITY: readonly ResearchSourceType[] = [
  ResearchSourceType.OFFICIAL,
  ResearchSourceType.ACADEMIC,
  ResearchSourceType.AGENCY,
  ResearchSourceType.NEWS,
  ResearchSourceType.REFERENCE,
  ResearchSourceType.FORUM,
  ResearchSourceType.SOCIAL,
  ResearchSourceType.VIDEO,
  ResearchSourceType.BLOG,
  ResearchSourceType.OTHER,
];

// invariant(wire): HTTP status classes (RFC 9110), 4xx client errors and 5xx server errors.
export const HTTP_CLIENT_ERROR_MIN = 400;
// invariant(wire): HTTP status classes (RFC 9110), 5xx server errors start here.
export const HTTP_SERVER_ERROR_MIN = 500;

/** A query restricted to one site, the only operator a job sends (`catalogQueriesOf`). */
export const DEEP_JOB_SITE_QUERY = /^site:\S+\s*/u;
// invariant(math): one shared word is chance ("December"), two is the same subject.
export const DEEP_JOB_SITE_MIN_SHARED_TOKENS = 2;
