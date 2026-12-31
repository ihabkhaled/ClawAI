import { DeepResearchStopReason } from '@/enums/deep-research.enum';
import { ResearchNoticeRuleKind } from '@/enums/research-notice-rule.enum';
import type { ResearchNoticeRule } from '@/types/research-notice.types';

/**
 * research-service stores warnings and errors as English text, some of it older vendor and driver text.
 * Nothing stored is ever printed: each known shape maps to one translated sentence, the rest to the
 * generic one. Every pattern is anchored or a fixed phrase, so a long hostile text is read once.
 * A new sentence or error code in research-service gets its line here
 * (`research-warning.utility.test.ts` reads the service's code enum).
 */
export const RESEARCH_GENERIC_WARNING_KEY = 'research.evidence.warningGeneric';

const N = 'researchNotice';
const PAGE_UNREAD = `${N}.page.unread`;
const { PAGE_REASON, DEPTH, DEEP } = ResearchNoticeRuleKind;

/** Tried in this order; the first match decides. */
export const RESEARCH_NOTICE_RULES: readonly ResearchNoticeRule[] = [
  { pattern: /^Provider .{1,200}? did not answer in time/u, key: `${N}.search.sourceSlow` },
  {
    pattern: /^Provider .{1,200}? skipped: (?:circuit open|daily limit)/u,
    key: `${N}.search.sourceSkipped`,
  },
  { pattern: /^Provider .{1,200}? skipped: .{0,200}?allowance/u, key: `${N}.search.planLimit` },
  { pattern: /^Provider .{1,200}? (?:failed|skipped):/u, key: `${N}.search.sourceFailed` },
  {
    pattern: /^Combined results from (?<count>\d{1,4}) providers/u,
    key: `${N}.search.combined`,
  },
  {
    pattern: /^Fetch failed for (?<detail>\S+): (?<reason>[\s\S]*)$/u,
    key: PAGE_UNREAD,
    kind: PAGE_REASON,
  },
  {
    pattern: /^Could not open the link you provided \((?<detail>\S+)\): (?<reason>[\s\S]*)$/u,
    key: PAGE_UNREAD,
    kind: PAGE_REASON,
  },
  {
    pattern: /^Could not crawl (?<detail>\S+): (?<reason>[\s\S]*)$/u,
    key: PAGE_UNREAD,
    kind: PAGE_REASON,
  },
  { pattern: /^Scrape failed for (?<detail>\S+):/u, key: `${N}.page.extractFailed` },
  { pattern: /^scrape\((?<detail>\S+)\): /u, key: `${N}.page.shortened` },
  { pattern: /^The link you provided \((?<detail>\S+)\) returned only/u, key: `${N}.page.shell` },
  {
    pattern: /^Prompt-injection patterns detected in (?<detail>\S+):/u,
    key: `${N}.page.injection`,
  },
  {
    pattern: /^Redacted \d+ secret-pattern match\(es\) in (?<detail>\S+)/u,
    key: `${N}.page.secrets`,
  },
  { pattern: /^The web search did not answer in time/u, key: 'research.searchTimedOut' },
  { pattern: /^The web search failed/u, key: 'research.searchFailed' },
  { pattern: /^The search query was shortened/u, key: `${N}.search.queryShortened` },
  { pattern: /^The main search query was skipped/u, key: `${N}.search.mainSkipped` },
  { pattern: /^Extra search queries were skipped/u, key: `${N}.search.extraSkipped` },
  { pattern: /^An extra search query failed/u, key: `${N}.search.extraFailed` },
  { pattern: /^Google results page \d+ could not be read/u, key: `${N}.search.resultsPageUnread` },
  { pattern: /^A research platform did not answer/u, key: `${N}.search.platformSilent` },
  { pattern: /Search results were withheld because/u, key: `${N}.search.weakResults` },
  { pattern: /^The request contained \d+ link\(s\)/u, key: `${N}.search.linksNotOpened` },
  { pattern: /^Crawl requested but the message/u, key: `${N}.search.crawlNoUrl` },
  {
    pattern: /^(?<count>\d{1,6}) page\(s\) skipped: disallowed by robots\.txt/u,
    key: `${N}.search.robotsSkipped`,
  },
  { pattern: /^Extract skipped because/u, key: `${N}.search.extractSkipped` },
  { pattern: /^Extraction stopped: the time limit/u, key: `${N}.search.extractTimeUp` },
  { pattern: /^Extraction stopped:/u, key: `${N}.search.extractStopped` },
  {
    pattern: /^Evidence truncated to (?<count>\d{1,6}) items \(had (?<total>\d{1,6})\)/u,
    key: `${N}.search.truncated`,
  },
  {
    pattern: /^Evidence check: (?<detail>[a-z0-9., -]{3,500}) carry the same text/u,
    key: `${N}.check.copies`,
  },
  {
    pattern:
      /^Evidence check: sources appear to report different figures on one point \((?<detail>[^)]{0,500})\)/u,
    key: `${N}.check.figures`,
  },
  {
    pattern:
      /^Evidence check: a model comparing the sources thinks (?<detail>[a-z0-9. -]{3,500}) may say/u,
    key: `${N}.check.models`,
  },
  {
    pattern:
      /^The audio or video you linked from (?<detail>\S+) was transcribed [\s\S]*Only the first part/u,
    key: `${N}.speech.transcribedPart`,
  },
  {
    pattern: /^The audio or video you linked from (?<detail>\S+) was transcribed /u,
    key: `${N}.speech.transcribed`,
  },
  {
    pattern: /^The audio or video you linked from (?<detail>\S+): its transcription/u,
    key: `${N}.speech.pending`,
  },
  {
    pattern:
      /^The audio or video you linked from (?<detail>\S+) was not transcribed: [^.]{0,200}?(?:your plan includes no|used up|limit for research|plan allows no)/u,
    key: `${N}.speech.limit`,
  },
  {
    pattern:
      /^The audio or video you linked from (?<detail>\S+) was not transcribed: (?:this site's|this domain|the site|this address|the file could not be downloaded)/u,
    key: `${N}.speech.site`,
  },
  {
    pattern:
      /^The audio or video you linked from (?<detail>\S+) was not transcribed: (?:the address did not|the file is larger|the recording is longer|the file could not be read|no speech|the linked media was blocked)/u,
    key: `${N}.speech.file`,
  },
  {
    pattern: /^The audio or video you linked from (?<detail>\S+) was not transcribed:/u,
    key: `${N}.speech.unavailable`,
  },
  { pattern: /^Research transcribes only one linked/u, key: `${N}.speech.oneFile` },
  {
    pattern: /^Research depth was limited to level (?<level>\d{1,2}): (?<reason>[^.]{0,200})/u,
    key: `${N}.depth.limited`,
    kind: DEPTH,
  },
  {
    pattern:
      /^Background research ran (?<queries>\d{1,6}) searches and read (?<pages>\d{1,6}) pages; it ended because (?<reason>[^.]{0,200})\./u,
    key: `${N}.deep.summary`,
    kind: DEEP,
  },
  { pattern: /^No sources: (?<reason>[^.]{0,200})\./u, key: `${N}.deep.noSources`, kind: DEEP },
  // The shapes of trace lines (shown only for a step that warned or failed).
  {
    pattern: /^(?<detail>https?:\/\/\S+): (?<reason>[\s\S]*)$/u,
    key: PAGE_UNREAD,
    kind: PAGE_REASON,
  },
  { pattern: /^\d+ results from /u, key: `${N}.search.warned` },
  { pattern: /^main query: no search provider answered/u, key: 'research.searchFailed' },
  { pattern: /^\d+\/\d+ platform API calls answered/u, key: `${N}.search.platformSilent` },
  // Why a page was not read, stored on its own (a run error or an extraction trace line).
  {
    pattern:
      /^(?<reason>(?:The server answered HTTP \d{3}|It (?:could not be reached|did not answer|is too large)|The (?:address is not allowed|site asked for a human check|web (?:page reading|extraction) allowance))[\s\S]*)$/u,
    key: PAGE_UNREAD,
    kind: PAGE_REASON,
  },
  { pattern: /^The web search allowance/u, key: `${N}.search.planLimit` },
];

/** Why a page was not read, tried in this order against the stored reason (old trails included). */
export const RESEARCH_PAGE_REASON_RULES: readonly ResearchNoticeRule[] = [
  { pattern: /CAPTCHA|JS_CHALLENGE|human check/u, key: `${N}.page.humanCheck` },
  { pattern: /ROBOTS_UNREACHABLE/u, key: `${N}.page.unreachable` },
  {
    pattern: /ROBOTS_DISALLOWED|BLOCKED_ROBOTS|robots\.txt|robotsDisallowed/u,
    key: `${N}.page.robots`,
  },
  { pattern: /PLAN_FEATURE_DISABLED|allowance|your plan/u, key: `${N}.page.planLimit` },
  { pattern: /HTTP (?:404|410)\b|\bNOT_FOUND\b/u, key: `${N}.page.notFound` },
  { pattern: /HTTP 429\b|RATE_LIMITED/u, key: `${N}.page.busy` },
  { pattern: /HTTP 4\d\d\b|FORBIDDEN|AUTH_REQUIRED|LEGAL_UNAVAILABLE/u, key: `${N}.page.refused` },
  { pattern: /HTTP 5\d\d\b/u, key: `${N}.page.siteError` },
  {
    pattern:
      /BLOCKED_SSRF|UNSAFE_URL|DOMAIN_(?:BLOCKED|NOT_ALLOWED)|FETCH_URL_BLOCKED|not allowed|not a valid|private\/loopback|cloud-metadata/u,
    key: `${N}.page.notAllowed`,
  },
  { pattern: /too large|exceeds max size/u, key: `${N}.page.tooLarge` },
  { pattern: /TIMEOUT|timed? ?out|did not answer in time/u, key: `${N}.page.timeout` },
  {
    pattern:
      /could not be reached|ECONN|ENOTFOUND|EAI_AGAIN|fetch failed|socket hang up|did not resolve/u,
    key: `${N}.page.unreachable`,
  },
];

/** Codes stored as a whole warning or error: every research-service error code, plus fetch outcomes. */
export const RESEARCH_CODE_KEYS: ReadonlyMap<string, string> = new Map(
  Object.entries<Record<string, readonly string[]>>({
    codes: {
      noProvider: [
        'PROVIDER_NOT_FOUND',
        'PROVIDER_DISABLED',
        'PROVIDER_AUTH_FAILED',
        'PROVIDER_UNAVAILABLE',
        'NO_ENABLED_PROVIDER',
        'ADAPTER_NOT_IMPLEMENTED',
        'UNSUPPORTED_PROVIDER',
        'NAME_TAKEN',
        'CONFIG_INVALID',
        'SEARCH_PROVIDER_KEY_REQUIRED_FOR_NEW_HOST',
        'ANTIVIRUS_UNAVAILABLE',
        'PROBE_RUN_ACTIVE',
      ],
      rateLimited: ['PROVIDER_RATE_LIMITED', 'PROVIDER_DAILY_CAP_REACHED'],
      repository: ['CLONE_FAILED', 'CLONE_UNSUPPORTED_HOST'],
      unsupported: ['WORKFLOW_NOT_IMPLEMENTED', 'INVALID_INTENT', 'UPLOAD_REJECTED'],
      notInPlan: ['PLAN_FEATURE_DISABLED'],
      planUnreadable: ['ENTITLEMENTS_UNAVAILABLE'],
      crawlLimit: [
        'RUNTIME_CRAWL_DISABLED',
        'RUNTIME_CRAWL_CONCURRENCY_EXCEEDED',
        'RUNTIME_CRAWL_DAILY_BUDGET_EXCEEDED',
        'RUNTIME_CRAWL_DAILY_RUNS_EXCEEDED',
      ],
      crawlNoPages: ['RUNTIME_CRAWL_NO_PAGES_READ'],
      crawlTimeout: ['RUNTIME_CRAWL_TIMEOUT'],
      crawlFailed: ['RUNTIME_CRAWL_INTERRUPTED', 'RUNTIME_CRAWL_FAILED'],
    },
    page: {
      unread: ['FETCH_FAILED', 'UNKNOWN_ERROR', 'FAILED'],
      timeout: ['FETCH_TIMEOUT', 'TIMEOUT'],
      busy: ['FETCH_HOST_BUSY'],
      robots: ['FETCH_ROBOTS_DISALLOWED', 'BLOCKED_ROBOTS'],
      notAllowed: [
        'FETCH_URL_BLOCKED',
        'DOMAIN_BLOCKED',
        'DOMAIN_NOT_ALLOWED',
        'UNSAFE_URL',
        'BLOCKED_SSRF',
      ],
      extractFailed: ['SCRAPE_FAILED', 'SCRAPE_UNSUPPORTED_PROFILE'],
      injection: ['CONTENT_INJECTION_DETECTED'],
      secrets: ['SECRET_REDACTED'],
    },
  }).flatMap(([section, group]) =>
    Object.entries(group).flatMap(([name, codes]) =>
      codes.map((code): [string, string] => [code, `${N}.${section}.${name}`]),
    ),
  ),
);

/** Read by the part before ":": the two codes with a sentence in `research.*`, and those keys themselves. */
export const RESEARCH_SEARCH_CODE_KEYS: ReadonlyMap<string, string> = new Map([
  ['SEARCH_FAILED', 'research.searchFailed'],
  ['SEARCH_TIMEOUT', 'research.searchTimedOut'],
  ['research.searchFailed', 'research.searchFailed'],
  ['research.searchTimedOut', 'research.searchTimedOut'],
]);

/** research-service `DEPTH_LIMIT_WARNINGS`, by the words it stores. */
export const RESEARCH_DEPTH_REASON_KEYS: ReadonlyMap<string, string> = new Map([
  ['your plan allows research up to this depth', `${N}.depth.planCap`],
  ['the deepest research level is switched off', `${N}.depth.levelFiveOff`],
  ['your plan could not be checked, so deep research was not used', `${N}.depth.planUnreadable`],
  ['the deep research runs of this month are used up', `${N}.depth.deepRunsUsed`],
  ['the research budget of this month is used up', `${N}.depth.budgetUsed`],
  [
    'research budgets could not be checked, so deep research was not used',
    `${N}.depth.ledgerUnavailable`,
  ],
]);

/** research-service `DEEP_JOB_STOP_TEXT`, by the words it stores. */
export const RESEARCH_DEEP_STOP_TEXTS: ReadonlyMap<string, DeepResearchStopReason> = new Map([
  ['it reached its search limit', DeepResearchStopReason.QUERY_CAP],
  ['it reached its time limit', DeepResearchStopReason.TIME_CAP],
  ['it reached its spending limit', DeepResearchStopReason.COST_CAP],
  ['it read as many pages as its size allows', DeepResearchStopReason.PAGE_CAP],
  ['new searches stopped finding new sources', DeepResearchStopReason.SATURATED],
  ['it had no new searches left to try', DeepResearchStopReason.NO_NEW_QUERIES],
  ['the search providers stopped answering', DeepResearchStopReason.PROVIDERS_UNAVAILABLE],
  [
    'no search provider is available for background research',
    DeepResearchStopReason.NO_SEARCH_PROVIDER,
  ],
  ['the web search or page read allowance ran out', DeepResearchStopReason.ALLOWANCE_USED],
  ['it was cancelled', DeepResearchStopReason.CANCELLED_BY_USER],
  ['background research was switched off', DeepResearchStopReason.FEATURE_SWITCHED_OFF],
  ['the plan no longer allows background research', DeepResearchStopReason.PLAN_NO_LONGER_ALLOWS],
  ['it was interrupted too many times', DeepResearchStopReason.TOO_MANY_RESTARTS],
  ['an internal error stopped it', DeepResearchStopReason.INTERNAL_ERROR],
  ['its privacy approval was missing', DeepResearchStopReason.CONSENT_MISSING],
]);

/** Only a web address or a checked host list is shown beside a sentence. */
export const RESEARCH_NOTICE_DETAIL_URL_PATTERN = /^(?:https?:\/\/\S|[a-z0-9-]+\.[a-z0-9-])/iu;
