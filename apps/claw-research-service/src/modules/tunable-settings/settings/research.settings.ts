import {
  defineRegistry,
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  SettingRelationOperator,
  SettingType,
} from '@claw/shared-settings';

import { TUNABLE_SETTINGS_SCOPE } from '../constants/tunable-settings.constants';
import { deepAdmissionSettings } from './deep-admission.settings';
import { deepAlertSettings } from './deep-alerts.settings';
import { deepDiscoverySettings } from './deep-discovery.settings';
import { deepFreeSettings } from './deep-free.settings';
import { deepDisclosureSettings } from './deep-disclosure.settings';
import { deepJobSettings, deepOwnerPauseSettings } from './deep-job.settings';
import { deepPlannerSettings } from './deep-planner.settings';
import { deepReuseSettings } from './deep-reuse.settings';
import { deepReportSettings } from './deep-report.settings';
import { deepShareSettings } from './deep-share.settings';
import { deepWorkerSettings } from './deep-worker.settings';
import { vendorReadSettingDefinitions } from './vendor-read.settings';

/**
 * Every admin-tunable number research-service owns (rule 76, ADR-295, ADR-300). A default here is the value the
 * code used before the key became a setting, so the first deploy changes nothing. Bounds come from the real limit
 * of each number, not from the default plus a margin.
 *
 * `crawlDefaultMaxPages` is the size of a site crawl when the caller named none. A caller-chosen size and the
 * runtime-crawl admin cap are separate numbers and stay below the hard ceiling `CRAWL_MAX_PAGES_CEILING`
 * (200, an invariant), which this key can never exceed: its own maximum is half of it.
 *
 * `sourceRetentionDays` is RAISE-ONLY. Lowering retention deletes stored sources and claims sooner, and a
 * deletion cannot be undone, so the minimum is the default: an admin can keep evidence longer, never shorter,
 * and a rollback, a reset or a missing or out-of-range stored value all land on the default, which deletes
 * exactly what the code always deleted. The maximum is 90 days: the rows carry the user id and the question
 * text, and keeping personal data longer than a quarter needs a privacy decision, not an admin edit.
 */
/** One whole-number setting; every deeper-research key below is a `Live` or `NextRun` caution that falls back to its default. */
function intSetting(input: {
  key: string;
  default: number;
  min: number;
  max: number;
  unit: string;
  group: string;
  description: string;
  appliesAt?: SettingAppliesAt;
  danger?: SettingDanger;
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
    group: input.group,
    appliesAt: input.appliesAt ?? SettingAppliesAt.NextRun,
    danger: input.danger ?? SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  });
}

const DEPTH_GROUP = 'Depth tables';
const GOOGLE_GROUP = 'Google';

export const researchSettingsRegistry = defineRegistry(
  TUNABLE_SETTINGS_SCOPE,
  {
    crawlDefaultMaxPages: defineSetting({
      key: 'research.crawlDefaultMaxPages',
      type: SettingType.Int,
      default: 20,
      min: 1,
      max: 100,
      step: 1,
      unit: 'pages',
      description:
        "How many pages one site crawl reads, the start page included, when the request did not name a size. Each page is a request to someone else's server and one billed page read, so a bigger default makes every such crawl slower and dearer. A request that names its own size, and the runtime crawl, ignore it. The hard ceiling of 200 pages stays fixed in code. 20 is what the service always used.",
      group: 'Crawl',
      appliesAt: SettingAppliesAt.Live,
      danger: SettingDanger.Caution,
      failMode: SettingFailMode.Default,
    }),
    sourceRetentionDays: defineSetting({
      key: 'research.sourceRetentionDays',
      type: SettingType.Int,
      default: 30,
      min: 30,
      max: 90,
      step: 1,
      unit: 'days',
      description:
        "How many days the stored evidence of a research run (pages read, snippets and the claims checked against them) is kept before the hourly cleanup deletes it for good. It can only be raised: 30 is the shortest, because lowering it would delete evidence sooner and a deletion cannot be undone. Longer keeps users' research data longer (it is tied to their account until they delete it). Applies at the next cleanup. 30 is what the service always used.",
      group: 'Retention',
      appliesAt: SettingAppliesAt.NextRun,
      danger: SettingDanger.Dangerous,
      failMode: SettingFailMode.Default,
    }),

    // ---- Page cache and fetch job retention (2026-12-17): the sweep that bounds the two fetch tables on disk.
    pageCacheRetentionDays: intSetting({
      key: 'research.pageCacheRetentionDays',
      default: 7,
      min: 1,
      max: 90,
      unit: 'days',
      group: 'Retention',
      appliesAt: SettingAppliesAt.NextRun,
      description:
        'How many days a cached web page is kept after it expired before the cleanup deletes it. An expired page is never served, so this only decides how long the unused copy stays on disk. Applies at the next cleanup.',
    }),
    fetchJobRetentionDays: intSetting({
      key: 'research.fetchJobRetentionDays',
      default: 30,
      min: 7,
      max: 90,
      unit: 'days',
      group: 'Retention',
      appliesAt: SettingAppliesAt.NextRun,
      danger: SettingDanger.Dangerous,
      description:
        "How many days a user's page-fetch record (address, status and text read) is kept before the cleanup deletes it for good. After that it leaves the user's fetch history. Saved research reports keep their own copy. A deletion cannot be undone. Applies at the next cleanup.",
    }),
    fetchRetentionIntervalMs: intSetting({
      key: 'research.fetchRetentionIntervalMs',
      default: 3_600_000,
      min: 60_000,
      max: 86_400_000,
      unit: 'ms',
      group: 'Retention',
      appliesAt: SettingAppliesAt.NextRun,
      description:
        'How often the page cache and fetch record cleanup runs, in milliseconds (3,600,000 is one hour). Applies after the current wait ends.',
    }),
    fetchRetentionBatchSize: intSetting({
      key: 'research.fetchRetentionBatchSize',
      default: 500,
      min: 50,
      max: 5000,
      unit: 'rows',
      group: 'Retention',
      appliesAt: SettingAppliesAt.NextRun,
      description:
        'How many rows one cleanup step deletes at a time. Small steps keep each database lock short so the API stays fast. Applies at the next cleanup.',
    }),
    fetchRetentionMaxRowsPerSweep: intSetting({
      key: 'research.fetchRetentionMaxRowsPerSweep',
      default: 20_000,
      min: 500,
      max: 1_000_000,
      unit: 'rows',
      group: 'Retention',
      appliesAt: SettingAppliesAt.NextRun,
      description:
        'The most rows one cleanup run deletes from each table before it waits for the next run. A backlog is worked off over several runs. Applies at the next cleanup.',
    }),

    // ---- Deeper web research (2026-12-16, "aggressive"): every number below is admin-editable, so a cost spike turns down without a release.
    mergedResultsCap: intSetting({
      key: 'research.search.mergedResultsCap',
      default: 16,
      min: 8,
      max: 40,
      unit: 'results',
      group: 'Search',
      description:
        'How many merged hits one search keeps after combining every provider (before it was the number one provider was asked for, so three providers that each returned 8 still left 8). Higher keeps more distinct pages for the page-reading step; it costs no extra provider call. Never below what the caller asked for. Applies to research runs only.',
    }),
    resultsPerProviderSearch: intSetting({
      key: 'research.search.resultsSearchOnly',
      default: 10,
      min: 1,
      max: 25,
      unit: 'results',
      group: 'Search',
      description:
        'Results each search provider is asked for in a search-only run. A caller that asks for more still gets more. A provider with a lower limit of its own (Ollama web search, Google pages, Brave, Tavily) is asked for its own maximum instead. Higher means more text per paid call and more pages to rank; 10 is one Google page.',
    }),
    resultsPerProviderFetch: intSetting({
      key: 'research.search.resultsSearchThenFetch',
      default: 10,
      min: 1,
      max: 25,
      unit: 'results',
      group: 'Search',
      description:
        'Results each search provider is asked for when the run goes on to read pages. A caller that asks for more still gets more. Providers with a lower limit of their own are asked for that maximum.',
    }),
    resultsPerProviderExtract: intSetting({
      key: 'research.search.resultsSearchAndExtract',
      default: 10,
      min: 1,
      max: 25,
      unit: 'results',
      group: 'Search',
      description:
        'Results each search provider is asked for when the run reads pages and extracts facts. It can never be lower than the search-only value (a deeper mode must not look at fewer results than a shallow one).',
    }),
    searchAutoCeilingMs: intSetting({
      key: 'research.search.autoCeilingMs',
      default: 20_000,
      min: 5_000,
      max: 22_000,
      unit: 'ms',
      group: 'Search',
      description:
        'Longest the slowest search provider may delay an answer when every provider runs in parallel. Each provider is also bound by its own timeout. The chat service waits 24 s for the search phase, so this cannot go above 22 s. Lower answers sooner and loses a slow provider; 20,000 is what the service always used.',
      appliesAt: SettingAppliesAt.Live,
    }),
    paidExpansionMaxPerRun: intSetting({
      key: 'research.search.paidExpansionMaxPerRun',
      default: 2,
      min: 0,
      max: 4,
      unit: 'queries',
      group: 'Search',
      description:
        'How many extra queries (expansion queries and later-round queries) Exa and Firecrawl may each answer in one research run, besides the first query they always answer. Each one is a paid call. 0 keeps them to one query per run, as before. A provider whose "expansion" option is set to false is never asked.',
      danger: SettingDanger.Dangerous,
    }),
    exaMaxCharacters: intSetting({
      key: 'research.search.exaMaxCharacters',
      default: 4_000,
      min: 500,
      max: 20_000,
      unit: 'characters',
      group: 'Search',
      description:
        'How much page text Exa returns per result. It is stored with the search answer and, with "use provider content" on, can stand in for opening the page. More text is a longer answer from Exa and a bigger cache entry.',
    }),
    braveContextMaxTokens: intSetting({
      key: 'research.search.braveContextMaxTokens',
      default: 16_384,
      min: 1_024,
      max: 32_768,
      unit: 'tokens',
      group: 'Search',
      description:
        'How much page text one Brave search may return, all its results together. The price of the search is the same; more text is a longer answer and a bigger cache entry.',
      appliesAt: SettingAppliesAt.Live,
    }),
    braveContextMaxTokensPerUrl: intSetting({
      key: 'research.search.braveContextMaxTokensPerUrl',
      default: 4_096,
      min: 512,
      max: 8_192,
      unit: 'tokens',
      group: 'Search',
      description:
        'The most page text Brave may return for one result. A higher number gives fewer results more room inside the whole-search limit.',
      appliesAt: SettingAppliesAt.Live,
    }),
    serpApiExtraRows: intSetting({
      key: 'research.search.serpApiExtraRows',
      default: 5,
      min: 0,
      max: 10,
      unit: 'rows',
      group: 'Search',
      description:
        'How many extra rows of a Google answer are read as evidence on top of the organic results: the answer box (at most one) and the "people also ask" questions. They come in the same paid call, so they cost nothing more. 0 reads only the organic results, as before.',
      appliesAt: SettingAppliesAt.Live,
    }),
    serpApiDailyCallCap: intSetting({
      key: 'research.search.serpApiDailyCallCap',
      default: 8,
      min: 0,
      max: 100_000,
      unit: 'calls',
      group: 'Search',
      description:
        'The most SerpAPI searches sent in one day (UTC), all SerpAPI engines together. After that SerpAPI is left out until the next day and the other search providers answer alone. 8 a day keeps the Free plan (250 a month) alive the whole month; raise it for a paid plan. 0 never asks SerpAPI. Connection tests are not counted.',
      appliesAt: SettingAppliesAt.Live,
    }),
    paidProviderDailyCallCap: intSetting({
      key: 'research.search.paidProviderDailyCallCap',
      default: 5_000,
      min: 0,
      max: 1_000_000,
      unit: 'calls',
      group: 'Search',
      description:
        'The most searches sent to one paid search vendor in one day (UTC): Tavily, Exa, Firecrawl, Brave and each custom provider vendor are counted separately. SerpAPI has its own limit. After that the vendor is left out until the next day and the other providers answer alone. 0 never asks any of these vendors. If the counter cannot be read, paid vendors are left out. Connection tests are not counted.',
      appliesAt: SettingAppliesAt.Live,
    }),
    creditRecheckMinutes: intSetting({
      key: 'research.search.creditRecheckMinutes',
      default: 360,
      min: 0,
      max: 43200,
      unit: 'minutes',
      group: 'Search',
      description:
        'How long a search provider that said it is out of credit stays left out before one test call checks it again. A monthly quota (SerpAPI, Brave) then comes back by itself on its first working call; the test of a provider that is still empty costs nothing. 0 never rechecks: only the "clear out of credit" button brings the row back.',
      appliesAt: SettingAppliesAt.Live,
    }),
    useProviderContent: defineSetting({
      key: 'research.useProviderContent',
      type: SettingType.Bool,
      default: true,
      unit: '',
      description:
        'When on, a long page text that Exa or Firecrawl already returned with a search hit counts as that page being read, so the page is not opened again (no extra fetch, no extra page unit). A short, empty or "turn on JavaScript" text is never used; those pages are still opened. Off opens every page itself, as before.',
      group: 'Pages',
      appliesAt: SettingAppliesAt.NextRun,
      danger: SettingDanger.Caution,
      failMode: SettingFailMode.Default,
    }),
    providerContentMinChars: intSetting({
      key: 'research.providerContentMinChars',
      default: 1_500,
      min: 300,
      max: 12_000,
      unit: 'characters',
      group: 'Pages',
      description:
        'The least text a search provider must have returned for a page before that text is used instead of opening the page. Higher means more pages are opened themselves. Only matters while "use provider content" is on.',
    }),
    fetchTopN: intSetting({
      key: 'research.pages.fetchTopN',
      default: 12,
      min: 4,
      max: 30,
      unit: 'pages',
      group: 'Pages',
      description:
        'How many search hits a run without a depth opens (before: 8). A run with a depth uses the per-depth page numbers below. Every page is a billed page read and takes part of the 30-second page phase; the page phase cuts off what is not finished.',
    }),
    fetchMaxPerHost: intSetting({
      key: 'research.pages.maxPerHost',
      default: 2,
      min: 1,
      max: 4,
      unit: 'pages',
      group: 'Pages',
      description:
        "Most pages one website may supply to a page batch, so one site cannot fill it. Higher is heavier on someone else's server (pages of one host are still read one after another).",
    }),
    fetchConcurrency: intSetting({
      key: 'research.pages.concurrency',
      default: 6,
      min: 2,
      max: 12,
      unit: 'pages',
      group: 'Pages',
      description:
        'How many pages of a batch are read at the same time, across different websites. Higher finishes sooner and uses more of this service and of the sidecars; 6 is what the service always used.',
    }),
    fetchPhaseDeadlineMs: intSetting({
      key: 'research.pages.phaseDeadlineMs',
      default: 30_000,
      min: 10_000,
      max: 45_000,
      unit: 'ms',
      group: 'Pages',
      description:
        'Wall-clock cap for the whole page-reading phase of one run. Pages that finished are used; the rest are reported as timed out. It can never be above the run deadline, and the run keeps the time extraction needs after it.',
    }),
    runWorkDeadlineMs: intSetting({
      key: 'research.run.workDeadlineMs',
      default: 52_000,
      min: 45_000,
      max: 53_500,
      unit: 'ms',
      group: 'Pages',
      description:
        'How long one search, read and extract run may take before this service stops waiting for other services. The chat service gives up on a run after 60 s and the answer needs 6.5 s after it, so this cannot go above 53.5 s. It must not be below the page-phase deadline.',
    }),
    depthQueries0: intSetting({
      key: 'research.depth.queries0',
      default: 1,
      min: 1,
      max: 20,
      unit: 'queries',
      group: DEPTH_GROUP,
      description:
        'Search queries (the primary plus its expansions) a run at depth 0 sends. Chat narrows this to its own table, so a number above what chat plans is never used. Higher costs more provider calls.',
    }),
    depthPages0: intSetting({
      key: 'research.depth.pages0',
      default: 12,
      min: 4,
      max: 30,
      unit: 'pages',
      group: DEPTH_GROUP,
      description:
        'Search hits a run at depth 0 opens. A plan level that sets its own page number (admin Research levels) still wins. Every page is a billed page read.',
    }),
    googleQueries0: intSetting({
      key: 'research.google.queries0',
      default: 1,
      min: 0,
      max: 20,
      unit: 'queries',
      group: GOOGLE_GROUP,
      description:
        "Paid Google (SerpApi) queries a run at depth 0 sends, the primary included. 0 switches Google off at this depth. The Google provider's own googleMaxQueriesPerRun option still applies on top (it can lower it, and from depth 3 replace it).",
      danger: SettingDanger.Dangerous,
    }),
    googlePages0: intSetting({
      key: 'research.google.pages0',
      default: 1,
      min: 1,
      max: 10,
      unit: 'pages',
      group: GOOGLE_GROUP,
      description:
        "Google result pages (10 results each, one paid SerpApi call per page) read for the primary query at depth 0. The Google provider's own googleMaxPages option still applies on top.",
      danger: SettingDanger.Dangerous,
    }),
    depthQueries1: intSetting({
      key: 'research.depth.queries1',
      default: 2,
      min: 1,
      max: 20,
      unit: 'queries',
      group: DEPTH_GROUP,
      description:
        'Search queries (the primary plus its expansions) a run at depth 1 sends. Chat narrows this to its own table, so a number above what chat plans is never used. Higher costs more provider calls.',
    }),
    depthPages1: intSetting({
      key: 'research.depth.pages1',
      default: 12,
      min: 4,
      max: 30,
      unit: 'pages',
      group: DEPTH_GROUP,
      description:
        'Search hits a run at depth 1 opens. A plan level that sets its own page number (admin Research levels) still wins. Every page is a billed page read.',
    }),
    googleQueries1: intSetting({
      key: 'research.google.queries1',
      default: 1,
      min: 0,
      max: 20,
      unit: 'queries',
      group: GOOGLE_GROUP,
      description:
        "Paid Google (SerpApi) queries a run at depth 1 sends, the primary included. 0 switches Google off at this depth. The Google provider's own googleMaxQueriesPerRun option still applies on top (it can lower it, and from depth 3 replace it).",
      danger: SettingDanger.Dangerous,
    }),
    googlePages1: intSetting({
      key: 'research.google.pages1',
      default: 2,
      min: 1,
      max: 10,
      unit: 'pages',
      group: GOOGLE_GROUP,
      description:
        "Google result pages (10 results each, one paid SerpApi call per page) read for the primary query at depth 1. The Google provider's own googleMaxPages option still applies on top.",
      danger: SettingDanger.Dangerous,
    }),
    depthQueries2: intSetting({
      key: 'research.depth.queries2',
      default: 4,
      min: 1,
      max: 20,
      unit: 'queries',
      group: DEPTH_GROUP,
      description:
        'Search queries (the primary plus its expansions) a run at depth 2 sends. Chat narrows this to its own table, so a number above what chat plans is never used. Higher costs more provider calls.',
    }),
    depthPages2: intSetting({
      key: 'research.depth.pages2',
      default: 12,
      min: 4,
      max: 30,
      unit: 'pages',
      group: DEPTH_GROUP,
      description:
        'Search hits a run at depth 2 opens. A plan level that sets its own page number (admin Research levels) still wins. Every page is a billed page read.',
    }),
    googleQueries2: intSetting({
      key: 'research.google.queries2',
      default: 2,
      min: 0,
      max: 20,
      unit: 'queries',
      group: GOOGLE_GROUP,
      description:
        "Paid Google (SerpApi) queries a run at depth 2 sends, the primary included. 0 switches Google off at this depth. The Google provider's own googleMaxQueriesPerRun option still applies on top (it can lower it, and from depth 3 replace it).",
      danger: SettingDanger.Dangerous,
    }),
    googlePages2: intSetting({
      key: 'research.google.pages2',
      default: 2,
      min: 1,
      max: 10,
      unit: 'pages',
      group: GOOGLE_GROUP,
      description:
        "Google result pages (10 results each, one paid SerpApi call per page) read for the primary query at depth 2. The Google provider's own googleMaxPages option still applies on top.",
      danger: SettingDanger.Dangerous,
    }),
    depthQueries3: intSetting({
      key: 'research.depth.queries3',
      default: 6,
      min: 1,
      max: 20,
      unit: 'queries',
      group: DEPTH_GROUP,
      description:
        'Search queries (the primary plus its expansions) a run at depth 3 sends. Chat narrows this to its own table, so a number above what chat plans is never used. Higher costs more provider calls.',
    }),
    depthPages3: intSetting({
      key: 'research.depth.pages3',
      default: 14,
      min: 4,
      max: 30,
      unit: 'pages',
      group: DEPTH_GROUP,
      description:
        'Search hits a run at depth 3 opens. A plan level that sets its own page number (admin Research levels) still wins. Every page is a billed page read.',
    }),
    googleQueries3: intSetting({
      key: 'research.google.queries3',
      default: 3,
      min: 0,
      max: 20,
      unit: 'queries',
      group: GOOGLE_GROUP,
      description:
        "Paid Google (SerpApi) queries a run at depth 3 sends, the primary included. 0 switches Google off at this depth. The Google provider's own googleMaxQueriesPerRun option still applies on top (it can lower it, and from depth 3 replace it).",
      danger: SettingDanger.Dangerous,
    }),
    googlePages3: intSetting({
      key: 'research.google.pages3',
      default: 2,
      min: 1,
      max: 10,
      unit: 'pages',
      group: GOOGLE_GROUP,
      description:
        "Google result pages (10 results each, one paid SerpApi call per page) read for the primary query at depth 3. The Google provider's own googleMaxPages option still applies on top.",
      danger: SettingDanger.Dangerous,
    }),
    depthQueries4: intSetting({
      key: 'research.depth.queries4',
      default: 10,
      min: 1,
      max: 20,
      unit: 'queries',
      group: DEPTH_GROUP,
      description:
        'Search queries (the primary plus its expansions) a run at depth 4 sends. Chat narrows this to its own table, so a number above what chat plans is never used. Higher costs more provider calls.',
    }),
    depthPages4: intSetting({
      key: 'research.depth.pages4',
      default: 18,
      min: 4,
      max: 30,
      unit: 'pages',
      group: DEPTH_GROUP,
      description:
        'Search hits a run at depth 4 opens. A plan level that sets its own page number (admin Research levels) still wins. Every page is a billed page read.',
    }),
    googleQueries4: intSetting({
      key: 'research.google.queries4',
      default: 4,
      min: 0,
      max: 20,
      unit: 'queries',
      group: GOOGLE_GROUP,
      description:
        "Paid Google (SerpApi) queries a run at depth 4 sends, the primary included. 0 switches Google off at this depth. The Google provider's own googleMaxQueriesPerRun option still applies on top (it can lower it, and from depth 3 replace it).",
      danger: SettingDanger.Dangerous,
    }),
    googlePages4: intSetting({
      key: 'research.google.pages4',
      default: 3,
      min: 1,
      max: 10,
      unit: 'pages',
      group: GOOGLE_GROUP,
      description:
        "Google result pages (10 results each, one paid SerpApi call per page) read for the primary query at depth 4. The Google provider's own googleMaxPages option still applies on top.",
      danger: SettingDanger.Dangerous,
    }),
    depthQueries5: intSetting({
      key: 'research.depth.queries5',
      default: 14,
      min: 1,
      max: 20,
      unit: 'queries',
      group: DEPTH_GROUP,
      description:
        'Search queries (the primary plus its expansions) a run at depth 5 sends. Chat narrows this to its own table, so a number above what chat plans is never used. Higher costs more provider calls.',
    }),
    depthPages5: intSetting({
      key: 'research.depth.pages5',
      default: 22,
      min: 4,
      max: 30,
      unit: 'pages',
      group: DEPTH_GROUP,
      description:
        'Search hits a run at depth 5 opens. A plan level that sets its own page number (admin Research levels) still wins. Every page is a billed page read.',
    }),
    googleQueries5: intSetting({
      key: 'research.google.queries5',
      default: 6,
      min: 0,
      max: 20,
      unit: 'queries',
      group: GOOGLE_GROUP,
      description:
        "Paid Google (SerpApi) queries a run at depth 5 sends, the primary included. 0 switches Google off at this depth. The Google provider's own googleMaxQueriesPerRun option still applies on top (it can lower it, and from depth 3 replace it).",
      danger: SettingDanger.Dangerous,
    }),
    googlePages5: intSetting({
      key: 'research.google.pages5',
      default: 5,
      min: 1,
      max: 10,
      unit: 'pages',
      group: GOOGLE_GROUP,
      description:
        "Google result pages (10 results each, one paid SerpApi call per page) read for the primary query at depth 5. The Google provider's own googleMaxPages option still applies on top.",
      danger: SettingDanger.Dangerous,
    }),

    // ---- Deep research worker container (2026-12-17): limits of the `research-worker` process.
    ...deepWorkerSettings,
    // How a job paces, retries and builds follow-up searches (rule 76).
    ...deepJobSettings,
    ...deepOwnerPauseSettings,
    ...deepDisclosureSettings,
    ...deepShareSettings,

    // ---- Deep research discovery (2026-12-17): engines, pages, fair selection, job size.
    ...deepDiscoverySettings,
    // Free public discovery sources (GDELT, Marginalia, Common Crawl, Wayback).
    ...deepFreeSettings,
    // Paid vendor reads of public content (ADR-309), kept in their own file.
    ...vendorReadSettingDefinitions,
    // ---- Deep research admission and settlement (2026-12-17): job-size bounds, start limit, retention.
    ...deepAdmissionSettings,
    ...deepAlertSettings,
    // ---- Deep research planner, notes, gaps and report hand-over (2026-12-17).
    ...deepPlannerSettings,
    ...deepReuseSettings,
    // ---- Deep research report: owner edits and translations.
    ...deepReportSettings,
    // ---- Source catalogue (Deep research, ADR-307): how much a protocol reader takes from one site.
    catalogFeedMaxItems: intSetting({
      key: 'research.catalog.feedMaxItems',
      default: 50,
      min: 5,
      max: 200,
      unit: 'links',
      group: 'Source catalogue',
      description:
        'How many links one read of a catalogue source (its feed, WordPress posts, forum topics, news sitemap) keeps. Each kept link can become a page the research job reads, so a higher number widens what one site contributes and can cost more page reads. Applies to the next read of a source.',
    }),
    catalogReaderMaxChars: intSetting({
      key: 'research.catalog.readerMaxChars',
      default: 1_000_000,
      min: 50_000,
      max: 4_000_000,
      unit: 'characters',
      group: 'Source catalogue',
      description:
        'The largest feed, sitemap or JSON body a catalogue reader parses. A longer body is refused whole, never cut and half read. Lower is safer against huge or hostile files; higher lets very large feeds through. Applies to the next read of a source.',
    }),
    catalogReaderMaxAttempts: intSetting({
      key: 'research.catalog.readerMaxAttempts',
      default: 8,
      min: 1,
      max: 20,
      unit: 'requests',
      group: 'Source catalogue',
      description:
        "The most requests one read or one probe of a catalogue source may make to that site while it looks for a feed or an API (saved feed, home page, advertised feeds, WordPress, Discourse, news sitemaps, guessed paths, social protocols). Each is a polite request to someone else's server and one page read of the plan, so higher finds more sites readable and asks that site for more. Applies to the next read.",
    }),
    catalogCandidatesPerSource: intSetting({
      key: 'research.catalog.candidatesPerSource',
      default: 5,
      min: 1,
      max: 20,
      unit: 'links',
      group: 'Source catalogue',
      description:
        "How many of a catalogue source's newest feed links become page candidates for a research job when the caller names no number. Each candidate can cost one page read, so a higher number lets one site take a bigger share of the job. Applies to the next request.",
      appliesAt: SettingAppliesAt.Live,
    }),
    catalogSourcesPerRequestMax: intSetting({
      key: 'research.catalog.sourcesPerRequestMax',
      default: 100,
      min: 10,
      max: 500,
      unit: 'sources',
      group: 'Source catalogue',
      description:
        'The most catalogue sources one planner or discovery request gets back (its feeds included). It bounds how many sites one research job can add from the catalogue in one step. Applies at once.',
      appliesAt: SettingAppliesAt.Live,
    }),
    // ---- Source catalogue probe runs (2026-12-18): the catalogue-wide probe that runs in the worker, and the nightly one.
    catalogProbeConcurrency: intSetting({
      key: 'research.catalog.probeRun.concurrency',
      default: 2,
      min: 1,
      max: 6,
      unit: 'sites',
      group: 'Source catalogue',
      description:
        "How many sites a catalogue-wide probe asks at the same moment. Each site is a different server, and every request still obeys robots.txt and the per-site read pacing, so a higher number finishes sooner and puts more load on the worker's CPU and network. 2 is deliberately gentle. Applies to the next batch.",
      appliesAt: SettingAppliesAt.Live,
    }),
    catalogProbePauseMs: intSetting({
      key: 'research.catalog.probeRun.pauseMs',
      default: 2_000,
      min: 0,
      max: 60_000,
      unit: 'ms',
      group: 'Source catalogue',
      description:
        'The pause between two batches of a catalogue-wide probe. It keeps a probe of thousands of sites polite and spreads the load over time. 0 removes the pause. Applies to the next batch.',
      appliesAt: SettingAppliesAt.Live,
    }),
    catalogProbeMaxSources: intSetting({
      key: 'research.catalog.probeRun.maxSources',
      default: 500,
      min: 10,
      max: 5_000,
      unit: 'sources',
      group: 'Source catalogue',
      description:
        'The most sources one catalogue-wide probe may visit, oldest-probed first. A bigger catalogue is probed in several runs. Bounds how long one run keeps the worker busy. Applies to the next run you start.',
    }),
    catalogProbeSourceTimeoutSeconds: intSetting({
      key: 'research.catalog.probeRun.sourceTimeoutSeconds',
      default: 60,
      min: 10,
      max: 300,
      unit: 'seconds',
      group: 'Source catalogue',
      description:
        'How long a catalogue-wide probe waits for one site before it records that site as not answering and moves on. A slow site can therefore never hold a run. Applies to the next site.',
      appliesAt: SettingAppliesAt.Live,
    }),
    catalogProbeNightlyEnabled: defineSetting({
      key: 'research.catalog.probeNightly.enabled',
      type: SettingType.Bool,
      default: false,
      unit: '',
      description:
        'When on, the worker probes the oldest-probed catalogue sources once a night, at the hour set below, so the verdicts do not go stale. Off by default: nothing probes until you switch it on. A night with a probe already running is skipped.',
      group: 'Source catalogue',
      appliesAt: SettingAppliesAt.Live,
      danger: SettingDanger.Caution,
      failMode: SettingFailMode.Default,
    }),
    catalogProbeNightlySources: intSetting({
      key: 'research.catalog.probeNightly.sources',
      default: 50,
      min: 1,
      max: 500,
      unit: 'sources',
      group: 'Source catalogue',
      description:
        'How many of the oldest-probed sources the nightly probe visits. Small on purpose: the whole catalogue is refreshed over many nights, not in one. Applies to the next night.',
      appliesAt: SettingAppliesAt.Live,
    }),
    catalogProbeNightlyHourUtc: intSetting({
      key: 'research.catalog.probeNightly.hourUtc',
      default: 3,
      min: 0,
      max: 23,
      unit: 'hour (UTC)',
      group: 'Source catalogue',
      description:
        'The hour of the day, in UTC, when the nightly catalogue probe starts. Pick a quiet hour for your users. Applies to the next night.',
      appliesAt: SettingAppliesAt.Live,
    }),
    // ---- Headless browser memory guard (2026-12-18): Chromium in `research-browser` is restarted before it fills its memory cap.
    headlessRecycleAfterPages: intSetting({
      key: 'research.headless.recycleAfterPages',
      default: 40,
      min: 5,
      max: 500,
      unit: 'pages',
      group: 'Pages',
      description:
        'After this many pages rendered by the headless browser, research-service waits for the pages in flight to finish and restarts the browser, which gives all of its memory back. A lower number keeps memory flatter and costs one browser start (about a second) more often. Applies from the next page.',
      appliesAt: SettingAppliesAt.Live,
    }),
    headlessRecycleRssMb: intSetting({
      key: 'research.headless.recycleRssMb',
      default: 1_200,
      min: 256,
      max: 1_800,
      unit: 'MB',
      group: 'Pages',
      description:
        'The headless browser is restarted early when the memory of Chromium and all its processes passes this size, checked a few times between two scheduled restarts. Keep it under the memory limit of the research-browser container (2048 MB) with room for a busy page. Applies from the next check.',
      appliesAt: SettingAppliesAt.Live,
    }),
    headlessCloseTimeoutSeconds: intSetting({
      key: 'research.headless.closeTimeoutSeconds',
      default: 5,
      min: 1,
      max: 30,
      unit: 'seconds',
      group: 'Pages',
      description:
        'How long research-service waits for the headless browser to close the window of a finished page before it gives up on that close and carries on, so a stuck page cannot hold up the next one. Applies from the next page.',
      appliesAt: SettingAppliesAt.Live,
    }),
  },
  {
    relations: [
      // A Large job never reads fewer pages, or may spend less, than a Standard one.
      {
        left: 'research.deepDiscovery.standardMaxPages',
        operator: SettingRelationOperator.LessOrEqual,
        right: 'research.deepDiscovery.largeMaxPages',
      },
      {
        left: 'research.deepDiscovery.standardMaxCostMicroUsd',
        operator: SettingRelationOperator.LessOrEqual,
        right: 'research.deepDiscovery.largeMaxCostMicroUsd',
      },
      // The first back-off wait never exceeds the longest one.
      {
        left: 'research.deepWorker.backoffBaseMs',
        operator: SettingRelationOperator.LessOrEqual,
        right: 'research.deepWorker.backoffMaxMs',
      },
      // A deeper mode must never look at fewer results than a shallower one.
      {
        left: 'research.search.resultsSearchOnly',
        operator: SettingRelationOperator.LessOrEqual,
        right: 'research.search.resultsSearchAndExtract',
      },
      // The page phase has to fit inside the run.
      {
        left: 'research.pages.phaseDeadlineMs',
        operator: SettingRelationOperator.LessOrEqual,
        right: 'research.run.workDeadlineMs',
      },
    ],
  },
);
