import { DeepJobRefusal } from '../enums/deep-job-refusal.enum';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import type { DeepJobPlanDefaults, DeepJobSettings } from '../types/deep-research.types';

export const DEEP_JOB_CONFIG_ID = 'default';
/** One advisory lock for every admission and claim: platform-wide counts cannot race. */
export const DEEP_JOB_LOCK_KEY = 'claw:research:deep-jobs';

/** Absolute ceilings no admin setting can pass. */
export const DEEP_JOB_QUERIES_MIN = 5;
export const DEEP_JOB_QUERIES_CEILING = 1000;
export const DEEP_JOB_PAGES_MIN = 1;
// invariant(capacity): the most pages any job may open, whatever its size or an admin setting says (plan 5.3 hard ceiling).
export const DEEP_JOB_PAGES_CEILING = 5000;
export const DEEP_JOB_MINUTES_MIN = 1;
export const DEEP_JOB_MINUTES_CEILING = 180;
// invariant(capacity): what one 2 GB worker container can hold; the admin job limit and `research.deepWorker.jobsAtOnce` stay under it.
export const DEEP_JOB_CONCURRENCY_CEILING = 5;
export const DEEP_JOB_PER_USER_CEILING = 3;
export const DEEP_JOB_QUEUE_CEILING = 100;
export const DEEP_JOB_DAILY_CEILING = 500;
// invariant(protocol): the retired `monthlyJobs` column keeps the range it always had, so no stored row turns invalid.
export const DEEP_JOB_MONTHLY_PER_PLAN_CEILING = 1000;
export const DEEP_JOB_SEARCH_INTERVAL_MIN_MS = 500;
export const DEEP_JOB_SEARCH_INTERVAL_MAX_MS = 60_000;

/** Used until an admin saves a row. OFF. */
export const DEEP_JOB_DEFAULT_SETTINGS: Readonly<DeepJobSettings> = {
  enabled: false,
  adminPreview: false,
  // invariant(db-column): mirrors the research_job_configs column default (launch defaults migration); an admin edits the saved row.
  maxConcurrentJobs: 3,
  maxQueuedJobs: 10,
  maxActiveJobsPerUser: 1,
  platformJobsPerDay: 10,
  // invariant(db-column): mirrors the research_job_configs column default (325 USD, temporary); an admin edits the saved row.
  platformMonthlyBudgetMicroUsd: 325_000_000,
  // invariant(security): the platform-wide per-job numbers start at the code ceilings, so untouched they never clamp a size's own registry numbers.
  maxQueriesPerJob: DEEP_JOB_QUERIES_CEILING,
  // invariant(security): the same code ceiling bounds this number too.
  maxPagesPerJob: DEEP_JOB_PAGES_CEILING,
  // invariant(security): the same code ceiling bounds this number too.
  maxMinutesPerJob: DEEP_JOB_MINUTES_CEILING,
  searchIntervalMs: 2000,
  updatedBy: null,
  updatedAt: null,
};

/**
 * What the admin screen fills a new plan row with. `monthlyJobs` 0 keeps it off. The three job numbers start at the
 * ceilings so a new row only lowers a size's numbers when an admin chooses to.
 */
export const DEEP_JOB_PLAN_DEFAULTS: Readonly<DeepJobPlanDefaults> = {
  monthlyJobs: 0,
  // invariant(security): a new plan row starts at the code ceilings; a size's registry numbers decide until an admin lowers it.
  maxQueries: DEEP_JOB_QUERIES_CEILING,
  // invariant(security): the same code ceiling bounds this number too.
  maxPages: DEEP_JOB_PAGES_CEILING,
  // invariant(security): the same code ceiling bounds this number too.
  maxMinutes: DEEP_JOB_MINUTES_CEILING,
  maxCostMicroUsd: null,
};

export const DEEP_JOB_TOPIC_MIN_CHARS = 8;
export const DEEP_JOB_TOPIC_MAX_CHARS = 500;
export const DEEP_JOB_QUESTION_MIN_CHARS = 3;
export const DEEP_JOB_QUESTION_MAX_CHARS = 300;
export const DEEP_JOB_MAX_QUESTIONS = 20;
export const DEEP_JOB_LIST_LIMIT = 20;

/** The head of a seed that follow-up and site queries are built on. */
export const DEEP_JOB_TOPIC_HEAD_WORDS = 12;
export const DEEP_JOB_TOPIC_HEAD_MAX_CHARS = 200;
/** A follow-up term must appear in titles from this many different sites. */
export const DEEP_JOB_TERM_MIN_HOSTS = 2;
export const DEEP_JOB_TERM_MIN_CHARS = 3;
/** Longer runs are not words (CJK sentences, ids, hashes). */
export const DEEP_JOB_TERM_MAX_CHARS = 30;
export const DEEP_JOB_DERIVED_PER_REFILL = 8;
export const DEEP_JOB_SITE_PER_REFILL = 4;
export const DEEP_JOB_DIGITS_ONLY_PATTERN = /^\p{N}+$/u;
/** Two words that start with this many equal characters are forms of one word. */
export const DEEP_JOB_VARIANT_PREFIX_CHARS = 6;
/** Sentence punctuation a follow-up query drops before it adds a word. */
export const DEEP_JOB_HEAD_END_MARKS: ReadonlySet<string> = new Set([
  '?',
  '!',
  '.',
  ',',
  ';',
  ':',
  '؟',
  '。',
  '？',
  '！',
]);

export const DEEP_JOB_SLICE_QUERIES = 5;
/** The most sources the job detail page lists (a view cap; the job itself may hold more). */
export const DEEP_JOB_MAX_SOURCES = 600;
export const DEEP_JOB_SNIPPET_MAX_CHARS = 6000;
export const DEEP_JOB_PAGES_PHASE_MS = 30_000;
/** One search can be several metered network calls; used for the upper cost estimate. */
export const DEEP_JOB_CALLS_PER_QUERY = 3;
/** The topic itself ranks its pages twice as high as a follow-up query does. */
export const DEEP_JOB_PRIMARY_WEIGHT = 2;
export const DEEP_JOB_RRF_K = 60;

/** Once per job the topic also goes to the academic platforms that have an official API. */
export const DEEP_JOB_ACADEMIC_PLATFORMS = 5;
/** Metered requests that round makes at most (PubMed makes two). */
export const DEEP_JOB_ACADEMIC_CALLS = 6;
export const DEEP_JOB_ACADEMIC_WEIGHT = 1;

export const DEEP_JOB_MAX_DRY_QUERIES = 20;
export const DEEP_JOB_FAILURES_BEFORE_BACKOFF = 3;
export const DEEP_JOB_MAX_CONSECUTIVE_FAILURES = 12;
export const DEEP_JOB_MAX_RESUMES = 5;
/** How long a job waits when auth-service cannot say what the owner's plan is. */
export const DEEP_JOB_PLAN_RETRY_MS = 60_000;

/** A job not finished this long after its owner started it ends with what it has. */
export const DEEP_JOB_TTL_MS = 24 * 60 * 60 * 1000;
export const DEEP_JOB_TX_MAX_WAIT_MS = 5000;
export const DEEP_JOB_TX_TIMEOUT_MS = 20_000;

export const DEEP_JOB_BUNDLE_ITEMS = 40;
export const DEEP_JOB_BUNDLE_CANDIDATES = 200;
export const DEEP_JOB_BUNDLE_QUERIES_SHOWN = 20;
export const DEEP_JOB_TOOL_MARKER = 'deep_research';

export const DEEP_JOB_REFUSAL_CODE_PREFIX = 'DEEP_RESEARCH_';
export const DEEP_JOB_REFUSAL_MESSAGE_KEY = 'research.deep.refused';
export const DEEP_JOB_NOT_READY_CODE = 'DEEP_RESEARCH_NO_RESULT';
export const DEEP_JOB_NOT_READY_MESSAGE_KEY = 'research.deep.no_result';

/** Refusals that are "come back later", not "your plan does not have this". */
export const DEEP_JOB_BUSY_REFUSALS: ReadonlySet<DeepJobRefusal> = new Set([
  DeepJobRefusal.ALREADY_RUNNING,
  DeepJobRefusal.QUEUE_FULL,
  DeepJobRefusal.PLATFORM_DAILY_LIMIT,
  DeepJobRefusal.TOO_MANY_STARTS,
  DeepJobRefusal.PLATFORM_BUDGET,
  DeepJobRefusal.USER_BUDGET,
]);

/** Stop reasons that end a job as CANCELLED. */
export const DEEP_JOB_CANCEL_REASONS: ReadonlySet<DeepJobStopReason> = new Set([
  DeepJobStopReason.CANCELLED_BY_USER,
  DeepJobStopReason.FEATURE_SWITCHED_OFF,
  DeepJobStopReason.PLAN_NO_LONGER_ALLOWS,
]);

/** Stop reasons that end a job as FAILED even when it kept some evidence. */
export const DEEP_JOB_FAILURE_REASONS: ReadonlySet<DeepJobStopReason> = new Set([
  DeepJobStopReason.TOO_MANY_RESTARTS,
  DeepJobStopReason.INTERNAL_ERROR,
]);

/** Fixed text for the bundle warning: numbers are added, never page text. */
export const DEEP_JOB_STOP_TEXT: Readonly<Record<DeepJobStopReason, string>> = {
  [DeepJobStopReason.QUERY_CAP]: 'it reached its search limit',
  [DeepJobStopReason.TIME_CAP]: 'it reached its time limit',
  [DeepJobStopReason.COST_CAP]: 'it reached its spending limit',
  [DeepJobStopReason.PAGE_CAP]: 'it read as many pages as its size allows',
  [DeepJobStopReason.SATURATED]: 'new searches stopped finding new sources',
  [DeepJobStopReason.NO_NEW_QUERIES]: 'it had no new searches left to try',
  [DeepJobStopReason.PROVIDERS_UNAVAILABLE]: 'the search providers stopped answering',
  [DeepJobStopReason.NO_SEARCH_PROVIDER]: 'no search provider is available for background research',
  [DeepJobStopReason.ALLOWANCE_USED]: 'the web search or page read allowance ran out',
  [DeepJobStopReason.CANCELLED_BY_USER]: 'it was cancelled',
  [DeepJobStopReason.FEATURE_SWITCHED_OFF]: 'background research was switched off',
  [DeepJobStopReason.PLAN_NO_LONGER_ALLOWS]: 'the plan no longer allows background research',
  [DeepJobStopReason.TOO_MANY_RESTARTS]: 'it was interrupted too many times',
  [DeepJobStopReason.INTERNAL_ERROR]: 'an internal error stopped it',
  [DeepJobStopReason.REPORT_NOT_WRITTEN]: 'the report could not be written in time',
};

/** Checkpoint counters that are 64-bit money columns (the rest are plain integers). */
export const DEEP_JOB_BIGINT_COUNTERS: ReadonlySet<string> = new Set([
  'costMicroUsd',
  'vendorCostMicroUsd',
]);

/** The health check lets a worker miss 6 beats; the readiness list says the same. */
// invariant(math): the same allowance as the container health check (research-worker.constants), not a business number.
export const WORKER_BEATS_TOLERATED = 6;
