import {
  FAILURE_SENTENCE_HUMAN_CHECK,
  FAILURE_SENTENCE_NOT_ALLOWED,
  FAILURE_SENTENCE_TIMEOUT,
  FAILURE_SENTENCE_TOO_LARGE,
  FAILURE_SENTENCE_UNREACHABLE,
} from './failure-sentence.constants';
import { RESEARCH_ALLOWANCE_REFUSAL_MESSAGES } from './research-usage.constants';
import { EXTRACTION_TIME_UP_REASON } from './research-run-budget.constants';
import { USER_LINK_HOST_BUSY_SENTENCE } from './user-link-read.constants';
import { ResearchErrorCode } from '../enums/research-error-code.enum';

/**
 * Reading rows written before every stored failure was a fixed sentence (2026-12-03): what may be
 * returned as stored, and what a raw reason is replaced with.
 */

/** Reasons and errors this service writes from fixed text only. */
export const STORED_FIXED_REASONS: ReadonlySet<string> = new Set<string>([
  ...RESEARCH_ALLOWANCE_REFUSAL_MESSAGES.values(),
  ...Object.values(ResearchErrorCode),
  EXTRACTION_TIME_UP_REASON,
  USER_LINK_HOST_BUSY_SENTENCE,
  FAILURE_SENTENCE_HUMAN_CHECK,
  FAILURE_SENTENCE_NOT_ALLOWED,
  FAILURE_SENTENCE_TIMEOUT,
  FAILURE_SENTENCE_TOO_LARGE,
  FAILURE_SENTENCE_UNREACHABLE,
  'It could not be processed.',
  'TIMEOUT',
  'FAILED',
  'BLOCKED_ROBOTS',
  'BLOCKED_SSRF',
  'ROBOTS_UNREACHABLE',
  'circuit open',
  'Did not finish inside the time limit for fetching pages.',
  'not a valid absolute URL.',
  // Trace notes that follow an address.
  'not a feed',
  'not a sitemap',
  'empty html/content',
]);

/** Whole fixed sentences with a name or a number in them. Anchored, bounded. */
export const STORED_FIXED_PATTERNS: readonly RegExp[] = [
  /^The server answered HTTP \d{3}\.$/u,
  /^Provider .{1,200}? did not answer in time and was left out of this search\.$/u,
  /^No sources: [^.]{0,200}\.$/u,
  /^The web search (?:did not answer in time|failed) \([^)]{0,100}\); the run continued without search results\.$/u,
  /^research\.search[A-Za-z]{1,40}$/u,
];

/**
 * A raw reason by what it says, in the order the web app reads reasons
 * (`RESEARCH_PAGE_REASON_RULES`), so the sentence a person sees does not change. The first group of
 * a status rule is the status to repeat; without one the rule's own status is used.
 */
export const STORED_REASON_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/CAPTCHA|JS_CHALLENGE|human check/u, FAILURE_SENTENCE_HUMAN_CHECK],
  [/ROBOTS_UNREACHABLE/u, 'ROBOTS_UNREACHABLE'],
  [
    /ROBOTS_DISALLOWED|BLOCKED_ROBOTS|robots\.txt|robotsDisallowed/u,
    ResearchErrorCode.FETCH_ROBOTS_DISALLOWED,
  ],
  [
    /PLAN_FEATURE_DISABLED|allowance|your plan/u,
    'The web search allowance of your plan does not cover this search.',
  ],
];

export const STORED_STATUS_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/HTTP (404|410)\b|\bNOT_FOUND\b/u, '404'],
  [/HTTP (429)\b|RATE_LIMITED/u, '429'],
  [/HTTP (4\d\d)\b|FORBIDDEN|AUTH_REQUIRED|LEGAL_UNAVAILABLE/u, '403'],
  [/HTTP (5\d\d)\b/u, '500'],
];

export const STORED_LATE_REASON_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [
    /BLOCKED_SSRF|UNSAFE_URL|DOMAIN_(?:BLOCKED|NOT_ALLOWED)|FETCH_URL_BLOCKED|not allowed|not a valid|private\/loopback|cloud-metadata|embedded credentials|unsupported protocol|invalid url/iu,
    FAILURE_SENTENCE_NOT_ALLOWED,
  ],
  [/too large|exceeds max size/iu, FAILURE_SENTENCE_TOO_LARGE],
  [/timed? ?out|did not answer in time/iu, FAILURE_SENTENCE_TIMEOUT],
  [
    /fetch failed|connection (?:refused|reset|closed)|ECONN|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH|socket|did not resolve|could not be reached/iu,
    FAILURE_SENTENCE_UNREACHABLE,
  ],
];

/** The warnings that end in a reason: group 1 is kept, group 2 is the reason. */
export const STORED_REASON_WARNINGS: readonly RegExp[] = [
  /^(Provider .{1,200}? (?:failed|skipped): )([\s\S]*)$/u,
  /^((?:Fetch failed for|Could not crawl|Scrape failed for) \S+: )([\s\S]*)$/u,
  /^(Could not open the link you provided \(\S+\): )([\s\S]*)$/u,
];

/** The warnings that end in a whole error of another step, which may name its provider. */
export const STORED_NESTED_WARNING =
  /^(An extra search query failed: |Google results page \d{1,3} could not be read: )([\s\S]*)$/u;

export const STORED_PROVIDER_FAILURE = /^(Provider .{1,200}? (?:failed|skipped): )([\s\S]*)$/u;
export const STORED_EXTRACTION_PREFIX = 'Extraction stopped: ';
export const STORED_EXTRACTION_SUFFIX = ' Pages keep the text that was read.';
export const STORED_WITHHELD_MARKER = 'Search results were withheld because';
export const STORED_FALLBACK_MARKER = ' Fallback search also failed: ';

/** A trace line of one page: `<url>: [STATUS] <reason>`, the status being optional. */
export const STORED_TRACE_PAGE_LINE = /^(https?:\/\/\S+: )([\s\S]*)$/u;
export const STORED_TRACE_STATUS_TAG = /^\[[A-Z_]{1,20}\] /u;
export const STORED_TRACE_WARNINGS_MARKER = ' warnings=';
export const STORED_TRACE_WARNINGS_SEPARATOR = ' | ';
/** Phases whose whole non-ok message is the reason (extraction phases are `scrape:<profile>`). */
export const STORED_TRACE_REASON_PHASE = /^(?:run\.failed|validate|scrape:[a-z_]{1,40})$/u;

/** A provider's stored health-check error that is already fixed text. */
export const STORED_VALIDATION_FIXED =
  /^(?:[A-Za-z]{1,40} requires apiKey|Fallback HTTP \d{3}|HTTP \d{3})$/u;
