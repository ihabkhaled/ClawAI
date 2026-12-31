import {
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

const GROUP = 'Deep research discovery';

/** One whole-number discovery setting. Every key falls back to its default, so a blink of the table never stops a job. */
function discoverySetting(input: {
  key: string;
  default: number;
  min: number;
  max: number;
  unit: string;
  description: string;
  danger?: SettingDanger;
  appliesAt?: SettingAppliesAt;
}): ReturnType<typeof defineSetting<SettingType.Int>> {
  return defineSetting({
    key: input.key,
    type: SettingType.Int,
    default: input.default,
    min: input.min,
    max: input.max,
    step: 1,
    unit: input.unit,
    description: input.description,
    group: GROUP,
    appliesAt: input.appliesAt ?? SettingAppliesAt.Live,
    danger: input.danger ?? SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  });
}

/**
 * How far a Deep research job goes and how it shares its page reads (rule 76, plan 6.3 P2-P4). Depth comes from many
 * query variants on many engines, 1 to 3 result pages each, never from paging one query (Google stops near 60 results).
 * The hard ceilings (5,000 pages read, 20,000 links seen) stay in code as invariants and no key here can pass them.
 */
export const deepDiscoverySettings = {
  adaptiveRoutingEnabled: defineSetting({
    key: 'research.deepRouting.adaptiveEnabled',
    type: SettingType.Bool,
    default: false,
    unit: '',
    description:
      'Off (exhaustive): every search of a Deep research job goes to every engine row. On (adaptive): the first searches go to every row, later ones to the rows that found the most new links, answered reliably, fast and cheaply for this job, plus one of the others in turn. If none of the chosen rows answers, the rest are asked, so no search is lost.',
    group: GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  routingSampleQueries: discoverySetting({
    key: 'research.deepRouting.sampleQueries',
    default: 6,
    min: 1,
    max: 50,
    unit: 'queries',
    description: 'Adaptive routing only: searches sent to every engine row before rows are ranked.',
  }),
  routingEnginesPerQuery: discoverySetting({
    key: 'research.deepRouting.enginesPerQuery',
    default: 3,
    min: 1,
    max: 20,
    unit: 'rows',
    description:
      'Adaptive routing only: best ranked engine rows asked for each search, besides the one other row asked in turn.',
  }),
  maxQueriesWithoutNewSite: discoverySetting({
    key: 'research.deepStop.maxQueriesWithoutNewSite',
    default: 40,
    min: 0,
    max: 500,
    unit: 'queries',
    description:
      'A job stops searching as saturated after this many answered searches in a row that brought no website it did not already have, once every planned language had its first search. 0 turns this rule off.',
  }),
  minNewSitesPerRound: discoverySetting({
    key: 'research.deepStop.minNewSitesPerRound',
    default: 1,
    min: 0,
    max: 100,
    unit: 'sites',
    description:
      'A follow-up round starts only if the one before brought at least this many new websites, a new conflicting account or fewer weak sub-questions. 0 turns this rule off.',
  }),
  pagesPerQuery: discoverySetting({
    key: 'research.deepDiscovery.pagesPerQuery',
    default: 2,
    min: 1,
    max: 3,
    unit: 'pages',
    danger: SettingDanger.Dangerous,
    description:
      'Result pages asked from each search engine row for each query of a Deep research job. Each page is one paid or metered call, so this multiplies the search cost of a job. A row that returns nothing new on a page is not asked for the next one. Google gives almost nothing past about 60 results, which is why more depth comes from more query variants, not more pages.',
  }),
  resultsPerPage: discoverySetting({
    key: 'research.deepDiscovery.resultsPerPage',
    default: 10,
    min: 5,
    max: 20,
    unit: 'results',
    description:
      'Results asked for on one result page of one engine row. Also the step between pages (page 2 starts after this many results). Engines that cap a page lower still answer with their own cap.',
  }),
  rateLimitBackoffMs: discoverySetting({
    key: 'research.deepDiscovery.rateLimitBackoffMs',
    default: 30_000,
    min: 1_000,
    max: 600_000,
    unit: 'ms',
    description:
      'How long one engine row is left alone after it answered "too many requests". Only that row waits; the other engines of the job keep searching.',
  }),
  maxPagesPerSite: discoverySetting({
    key: 'research.deepDiscovery.maxPagesPerSite',
    default: 5,
    min: 1,
    max: 20,
    unit: 'pages',
    description:
      'Most pages of one website a Deep research job reads. Lower gives smaller sites a fairer share of the reads; higher lets a rich site be read deeper. 5 is what background research always used.',
  }),
  maxSourceTypeSharePercent: discoverySetting({
    key: 'research.deepDiscovery.maxSourceTypeSharePercent',
    default: 50,
    min: 10,
    max: 100,
    unit: '%',
    description:
      "Largest share of one job's page reads that one source type (news, forum, blog, social, video, academic, official) may take while other types still have candidates. 100 turns the quota off.",
  }),
  maxLanguageSharePercent: discoverySetting({
    key: 'research.deepDiscovery.maxLanguageSharePercent',
    default: 70,
    min: 10,
    max: 100,
    unit: '%',
    description:
      "Largest share of one job's page reads that one language may take while other languages still have candidates. 100 turns the quota off.",
  }),
  deepRankSharePercent: discoverySetting({
    key: 'research.deepDiscovery.deepRankSharePercent',
    default: 25,
    min: 0,
    max: 60,
    unit: '%',
    description:
      'Share of the page reads reserved for results from result page 2 and beyond, so low-ranked sources get a fair chance. 0 turns the reservation off.',
  }),
  newSiteSharePercent: discoverySetting({
    key: 'research.deepDiscovery.newSiteSharePercent',
    default: 15,
    min: 0,
    max: 50,
    unit: '%',
    description:
      'Share of the page reads reserved for websites this job has not read from yet, taken before the ranked order. 0 turns the reservation off.',
  }),
  extraCandidatePercent: discoverySetting({
    key: 'research.deepDiscovery.extraCandidatePercent',
    default: 30,
    min: 0,
    max: 100,
    unit: '%',
    description:
      "Extra candidates picked beyond the pages a slice must read, so a page that cannot be read is replaced by the next candidate of the same type. Replacements are counted against the job's page cap only when read.",
  }),
  readRetries: discoverySetting({
    key: 'research.deepDiscovery.readRetries',
    default: 2,
    min: 0,
    max: 2,
    unit: 'retries',
    description:
      'Retries of a page read that failed for a passing reason (timeout, busy site, 5xx). A robots.txt refusal is never attempted and never retried. The ceiling of 2 is fixed.',
  }),
  readRetryBackoffMs: discoverySetting({
    key: 'research.deepDiscovery.readRetryBackoffMs',
    default: 1_000,
    min: 100,
    max: 30_000,
    unit: 'ms',
    description:
      'Wait before the first retry of a page read; the second retry waits twice as long.',
  }),
  discoveryStandardMaxPages: discoverySetting({
    key: 'research.deepDiscovery.standardMaxPages',
    default: 500,
    min: 50,
    max: 2_000,
    unit: 'pages',
    danger: SettingDanger.Dangerous,
    description:
      'Pages a Standard size Deep research job may read (plans Free to Pro). Plan 300 to 600. The hard code ceiling of 5,000 pages can never be passed.',
  }),
  discoveryLargeMaxPages: discoverySetting({
    key: 'research.deepDiscovery.largeMaxPages',
    default: 1_500,
    min: 100,
    max: 5_000,
    unit: 'pages',
    danger: SettingDanger.Dangerous,
    description:
      'Pages a Large size Deep research job may read (plans Team and above). Memory stays bounded because page text is handled in batches and only excerpts are stored.',
  }),
  standardMaxCostMicroUsd: discoverySetting({
    key: 'research.deepDiscovery.standardMaxCostMicroUsd',
    default: 750_000,
    min: 10_000,
    max: 10_000_000,
    unit: 'micro-USD',
    danger: SettingDanger.Dangerous,
    description:
      'Platform money one Standard job may spend on searches and page reads (750,000 = $0.75). A job at its cap stops searching and goes on with what it has.',
  }),
  largeMaxCostMicroUsd: discoverySetting({
    key: 'research.deepDiscovery.largeMaxCostMicroUsd',
    default: 1_250_000,
    min: 10_000,
    max: 10_000_000,
    unit: 'micro-USD',
    danger: SettingDanger.Dangerous,
    description:
      'Platform money one Large job may spend on searches and page reads (1,250,000 = $1.25). A job at its cap stops searching and goes on with what it has.',
  }),
  maxLinksPerJob: discoverySetting({
    key: 'research.deepDiscovery.maxLinksPerJob',
    default: 3_000,
    min: 100,
    max: 20_000,
    unit: 'links',
    description:
      'Result links one job keeps (the rest are counted but dropped). Each link stores a short snippet only. The hard code ceiling of 20,000 can never be passed.',
  }),
  readBatchSize: discoverySetting({
    key: 'research.deepDiscovery.readBatchSize',
    default: 40,
    min: 5,
    max: 200,
    unit: 'pages',
    description:
      'Pages read and written to the database in one batch. Page text lives in memory only for one batch, so a smaller batch lowers the worker memory of a big job and a larger one saves database writes.',
  }),
  newsResolvePerSlice: discoverySetting({
    key: 'research.deepDiscovery.newsResolvePerSlice',
    default: 40,
    min: 0,
    max: 200,
    unit: 'links',
    description:
      'News redirect links (news.google.com) turned into the real article address per slice, through the safe fetch path, before they are ranked. 0 leaves such links as they are.',
  }),
} as const;
