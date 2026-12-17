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
];

// invariant(wire): HTTP status classes (RFC 9110), 4xx client errors and 5xx server errors.
export const HTTP_CLIENT_ERROR_MIN = 400;
// invariant(wire): HTTP status classes (RFC 9110), 5xx server errors start here.
export const HTTP_SERVER_ERROR_MIN = 500;
