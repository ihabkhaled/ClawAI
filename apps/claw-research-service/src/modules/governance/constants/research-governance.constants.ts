import { EVIDENCE_FETCH_TOP_N } from '../../../common/constants/evidence.constants';
import { DIRECT_FETCH_MAX_URLS } from '../../../common/constants/url-detection.constants';
import { ResearchDepthLimitReason } from '../enums/research-depth-limit-reason.enum';
import { researchSettingsRegistry } from '../../tunable-settings/settings/research.settings';
import type { PlanLimit, UnitCosts } from '../types/research-governance.types';

export const RESEARCH_GOVERNANCE_CONFIG_ID = 'default';

/** Depth 4 and 5 are the deep levels: they need a plan row, a monthly deep run and the money check. */
export const DEEP_MIN_DEPTH = 4;
export const LEVEL_FIVE = 5;
/**
 * The deepest level anything gets without a readable plan row: the maximum before
 * this feature. Also the ceiling of `fallbackMaxDepth`.
 */
export const SAFE_MAX_DEPTH = 3;
/** A plan row may not switch research off (the plan's research unlock does that). */
export const PLAN_MIN_DEPTH = 1;
/** Depths up to this one are always allowed, so no plan lookup happens for them. */
export const ALWAYS_ALLOWED_DEPTH = 1;
/** Once the money budget is spent a run still searches, but only a quick lookup. */
export const BUDGET_SPENT_DEPTH = 1;

/** Admin bounds of one depth row. */
export const LEVEL_QUERIES_MIN = 1;
export const LEVEL_QUERIES_MAX = 14;
/** Never fewer pages than a run with no depth reads; never more than the registry allows a depth row (a crawl-sized bundle grows to fit). */
export const LEVEL_PAGES_MIN = EVIDENCE_FETCH_TOP_N;
export const LEVEL_PAGES_MAX = researchSettingsRegistry.settings.depthPages5.max;
export const LEVEL_COUNT = 6;

export const MONTHLY_DEEP_RUNS_MAX = 10_000;
/** Minutes of linked media per user per month (ADR-251): a typing guard, about a week of audio. */
export const MONTHLY_MEDIA_MINUTES_MAX = 10_000;
/** $1,000,000 in micro-USD: a typing guard, far above any real budget. */
export const MONTHLY_BUDGET_MICRO_USD_MAX = 1_000_000_000_000;
/** $10 per call in micro-USD. */
export const UNIT_COST_MICRO_USD_MAX = 10_000_000;
export const PLAN_SLUG_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/u;

export const NO_UNIT_COSTS: UnitCosts = {
  search: {},
  platformCall: 0,
  pageFetch: 0,
  pageExtract: 0,
};

/**
 * Seeded create-if-missing by plan slug (research engine plan §8.4, except Free stays at L3,
 * Starter L3, Plus/Pro L4, Team/Scale L5 while level 5 itself stays off). The
 * deep-run counts are starting values an admin changes on the research budgets
 * page; no money budget is seeded because no unit price is.
 */
export const PLAN_LIMIT_SEED: readonly PlanLimit[] = [
  // Free keeps the depth it had before this release: a lower one needs the owner's approval.
  {
    planSlug: 'free',
    maxDepth: 3,
    monthlyDeepRuns: 0,
    monthlyBudgetMicroUsd: null,
    monthlyMediaMinutes: 20,
  },
  {
    planSlug: 'starter',
    maxDepth: 3,
    monthlyDeepRuns: 0,
    monthlyBudgetMicroUsd: null,
    monthlyMediaMinutes: 30,
  },
  {
    planSlug: 'plus',
    maxDepth: 4,
    monthlyDeepRuns: 20,
    monthlyBudgetMicroUsd: null,
    monthlyMediaMinutes: 50,
  },
  {
    planSlug: 'pro',
    maxDepth: 4,
    monthlyDeepRuns: 40,
    monthlyBudgetMicroUsd: null,
    monthlyMediaMinutes: 80,
  },
  {
    planSlug: 'team',
    maxDepth: 5,
    monthlyDeepRuns: 60,
    monthlyBudgetMicroUsd: null,
    monthlyMediaMinutes: 110,
  },
  {
    planSlug: 'scale',
    maxDepth: 5,
    monthlyDeepRuns: 100,
    monthlyBudgetMicroUsd: null,
    monthlyMediaMinutes: 140,
  },
];

/** The admin's settings are re-read at most this often; a save clears the cache at once. */
export const GOVERNANCE_CACHE_TTL_MS = 30_000;
/** A deep run still RUNNING after this long no longer holds money (the process died). */
export const COST_HOLD_TTL_MS = 15 * 60 * 1000;
export const COST_RETENTION_DAYS = 400;
export const COST_SWEEP_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Upper bounds used for the money held while a deep run runs: platform API calls
 * of one run, and pasted links opened beside the search hits.
 */
export const WORST_CASE_PLATFORM_CALLS = 12;
export const WORST_CASE_DIRECT_PAGES = DIRECT_FETCH_MAX_URLS;

export const COST_REPORT_DEFAULT_DAYS = 30;
export const COST_REPORT_MAX_DAYS = COST_RETENTION_DAYS;
export const COST_REPORT_DEFAULT_LIMIT = 50;
export const COST_REPORT_MAX_LIMIT = 200;

/** The sentence a bundle warning carries when a depth was lowered (rule 41: said, never silent). */
export const DEPTH_LIMIT_WARNINGS: Readonly<Record<ResearchDepthLimitReason, string>> = {
  [ResearchDepthLimitReason.PLAN_CAP]: 'your plan allows research up to this depth',
  [ResearchDepthLimitReason.LEVEL_FIVE_OFF]: 'the deepest research level is switched off',
  [ResearchDepthLimitReason.PLAN_UNREADABLE]:
    'your plan could not be checked, so deep research was not used',
  [ResearchDepthLimitReason.DEEP_RUNS_USED]: 'the deep research runs of this month are used up',
  [ResearchDepthLimitReason.BUDGET_USED]: 'the research budget of this month is used up',
  [ResearchDepthLimitReason.LEDGER_UNAVAILABLE]:
    'research budgets could not be checked, so deep research was not used',
};
