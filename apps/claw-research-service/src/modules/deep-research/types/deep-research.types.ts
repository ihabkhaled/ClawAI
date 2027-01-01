import type {
  DeepResearchAllowanceSnapshot,
  DeepResearchBillingKind,
  DeepResearchBudgetChoice,
  DeepResearchJobOrigin,
  DeepResearchJobSize,
  DeepResearchMoneyView,
  DeepResearchPause,
} from '@claw/shared-types';
import type { DeepResearchScope } from './deep-research-scope.types';
import type {
  ResearchJob,
  ResearchJobStatus,
  ResearchOwnershipLabel,
  ResearchPlatform,
  ResearchReadRoute,
  ResearchSourceType,
} from '../../../generated/prisma';
import type { UnitCosts } from '../../governance/types/research-governance.types';
import type { EvidenceBundle } from '../../research/types/evidence-bundle.types';
import type { DeepEngineStats, DeepJobCandidate, DeepJobQueryMeta } from './deep-discovery.types';
import type { DeepJobOptionTerms, DeepJobOptionWork } from './deep-job-option.types';
import type { DeepJobRefusal } from '../enums/deep-job-refusal.enum';
import type { DeepResearchAvailability } from '../enums/deep-research-availability.enum';
import type { DeepJobReportStatus } from '../enums/deep-job-report-status.enum';
import type { DeepJobStep } from '../enums/deep-job-step.enum';
import type { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';

export type DeepJobSettings = {
  /** On for everyone. False with `adminPreview` true = administrators only; both false = off. */
  enabled: boolean;
  /** Administrators may use it while `enabled` is false. */
  adminPreview: boolean;
  maxConcurrentJobs: number;
  maxQueuedJobs: number;
  maxActiveJobsPerUser: number;
  platformJobsPerDay: number;
  platformMonthlyBudgetMicroUsd: number | null;
  maxQueriesPerJob: number;
  maxPagesPerJob: number;
  maxMinutesPerJob: number;
  searchIntervalMs: number;
  updatedBy: string | null;
  updatedAt: string | null;
};

export type DeepJobCaps = {
  maxQueries: number;
  maxPages: number;
  maxMinutes: number;
  maxCostMicroUsd: number | null;
};

/** The limits a customer is shown: never what the job may spend, which is internal. */
export type DeepJobShownCaps = Omit<DeepJobCaps, 'maxCostMicroUsd'>;

/** The allowance a customer is shown: auth-service's per-job cap is removed. */
export type DeepJobShownAllowance = Omit<DeepResearchAllowanceSnapshot, 'maxCostMicroUsdPerJob'>;

/**
 * `monthlyJobs` is retired: auth-service counts the month now (ADR-307). The column stays so no row is
 * rewritten, and the admin screen keeps showing it, but nothing reads it for a decision.
 */
export type DeepJobPlanDefaults = DeepJobCaps & { monthlyJobs: number };

export type DeepJobPlan = DeepJobPlanDefaults & { planSlug: string };

/** What a caller may lower (never raise) for one job. */
export type DeepJobRequestedCaps = {
  maxQueries?: number;
  maxPages?: number;
  maxMinutes?: number;
};

/** What is known about the user's plan. */
export type DeepJobUserFacts = {
  /** False when auth-service could not say. */
  readable: boolean;
  isAdmin: boolean;
  planSlug: string | null;
  /** A trial or default plan: it counts as Free for the queue cap, whatever its name. */
  openTier?: boolean;
  /** The plan's research unlock. */
  researchAllowed: boolean;
};

/** Counts read under the admission lock. */
export type DeepJobUsage = {
  userActive: number;
  queued: number;
  jobsToday: number;
  /** Every job this user created today, whether or not it ran. */
  userStartsToday: number;
  /** Queued jobs of Free and no-plan accounts. */
  queuedFree: number;
  /** This month's job spend plus what active jobs may still spend. */
  platformCommittedMicroUsd: number;
  /** The user's whole research spend this month (the cost ledger). */
  userMonthSpentMicroUsd: number;
};

export type DeepJobUsageWindow = {
  userId: string;
  dayStart: Date;
  monthStart: Date;
};

export type DeepJobAdmissionInput = {
  settings: DeepJobSettings;
  facts: DeepJobUserFacts;
  usage: DeepJobUsage;
  /** Starts one user may make in a UTC day (registry). */
  startsPerUserPerDay: number;
  maxQueuedFreeJobs: number;
  /** Queue places kept for paid plans (registry). */
  /** The money this job would hold. */
  reserveMicroUsd: number;
  /** The plan's monthly research money budget per user (research governance); null = none. */
  userBudgetMicroUsd: number | null;
};

/** Everything an admission decision reads before it takes the lock. */
export type DeepJobAdmissionContext = {
  settings: DeepJobSettings;
  facts: DeepJobUserFacts;
  plan: DeepJobPlan | null;
  prices: UnitCosts;
  /** The plan's monthly research money budget per user; null = none. */
  userBudgetMicroUsd: number | null;
};

export type DeepJobPlanState = {
  pending: string[];
  /** Charged and being searched; searched again if a worker died here. */
  inflight: string[];
  /** Keys of every query ever scheduled, so none is asked twice. */
  used: string[];
  siteCursor: number;
  dryQueries: number;
  cachedSearches: number;
  providersUsed: string[];
  /** The one academic round was charged. */
  academicAsked: boolean;
  /** The one social round was started. */
  socialAsked: boolean;
  /** A gap round's question for the social rows, waiting for the next search. Cleared when it is charged. */
  socialFollowUp?: DeepSocialFollowUp;
  /** What the planner said about a queued query, by `queryKeyOf(query)`. Absent on a job started before planning. */
  meta?: Record<string, DeepJobQueryMeta>;
  /** Searches per planned language (plan 6.4). Absent on a job started before it was recorded. */
  languages?: Record<string, DeepJobLanguageTally>;
  /** Searches by whether any engine answered. Kept only for a job of a newer price rule, which is priced on them. */
  searchUnits?: DeepJobSearchUnits;
  /** The work of the options a person added, by price line. Absent on a job without options. */
  optionWork?: Record<string, DeepJobOptionWork>;
  /** Answered searches in a row that brought no new website. */
  drySiteQueries?: number;
  /** What each engine row did for this job; adaptive routing ranks them with it. */
  engines?: Record<string, DeepEngineStats>;
  /** The language and date choices of the person; absent = automatic. */
  scope?: DeepResearchScope;
  /** Set when the owner redirected the job: it plans once more, keeping the gap rounds it already used. */
  replan?: { gapRounds: number };
};

/** `round` is the gap round (from 1); it names the paid operation, so a restarted worker never pays one twice. */
export type DeepSocialFollowUp = { query: string; round: number };

/** One unit = one search, however many engines and result pages it was sent to. */
export type DeepJobSearchUnits = {
  /** At least one engine answered; "found nothing" is an answer. */
  answered: number;
  /** No engine answered and neither the owner's allowance nor the job's limit was the reason. */
  failed: number;
};

/** Result-page requests sent and answered for one language, and pages found that the job did not have. */
export type DeepJobLanguageTally = { sent: number; answered: number; found: number };

/** What the academic round of a job found. */
export type DeepJobAcademicFound = {
  hits: DeepJobHit[];
  providersUsed: string[];
  /** Vendor money (measured plus estimated) the round booked on the job, in micro-USD. */
  vendorCostMicroUsd?: number;
};

export type DeepJobSeeds = {
  topic: string;
  questions: readonly string[];
};

export type DeepJobSitePlatform = {
  domain: string;
};

export type DeepJobTitle = {
  host: string;
  title: string | null;
};

export type DeepJobRefillInput = {
  state: DeepJobPlanState;
  seeds: DeepJobSeeds;
  titles: readonly DeepJobTitle[];
  sites: readonly DeepJobSitePlatform[];
  /** The job-run limits of this slice; the seeded defaults when absent. */
  limits?: Pick<
    DeepJobRunLimits,
    'sliceQueries' | 'derivedPerRefill' | 'sitePerRefill' | 'termMinHosts'
  >;
};

export type DeepJobHit = {
  url: string;
  canonicalKey: string;
  host: string;
  title: string | null;
  snippet: string;
  /** The page text the search provider returned with this hit, cut to the excerpt length. Never a column. */
  providerText?: string;
  /** That text stands in for opening the page: long enough and the fetch would be allowed. Never a column. */
  providerRead?: boolean;
  /** Whose index answered (Google sold by two vendors is one). Never a column. */
  origin?: string;
  query: string;
  score: number;
  providerKind: string | null;
  publishedAt: Date | null;
  /** Where the engine ranked it (1-based page and position), the query's language and country, and its type. */
  rankPage?: number;
  rankPosition?: number;
  language?: string | null;
  country?: string | null;
  sourceType?: ResearchSourceType;
};

export type DeepJobSourceBrief = DeepJobCandidate;

export type DeepJobReadPage = {
  id: string;
  title: string | null;
  snippet: string;
  contentHash: string;
  readRoute: ResearchReadRoute;
};

/** The counters stored as 8-byte integers. */
export type DeepJobBigintCounter = 'costMicroUsd' | 'vendorCostMicroUsd';

/** The counters a checkpoint adds to (never sets), so a stale value cannot overwrite one. */
export type DeepJobCounter =
  | 'queriesUsed'
  | 'pagesUsed'
  | 'pagesRead'
  | 'failedQueries'
  | 'slices'
  | 'searchCalls'
  | 'platformCalls'
  | 'pageFetches'
  | 'costMicroUsd'
  | 'activeMs'
  | 'searchesAnswered'
  | 'linksSeen'
  | 'pagesAttempted'
  | 'pagesReplaced'
  | 'pagesBlocked'
  | 'vendorCostMicroUsd';

/** One fenced write of a job: counters and its sources, all or nothing. */
export type DeepJobCheckpoint = {
  jobId: string;
  leaseToken: string;
  leaseUntil: Date;
  planState?: DeepJobPlanState;
  add: Partial<Record<DeepJobCounter, number>>;
  consecutiveFailures?: number;
  /** Real results were recorded: the restart counter starts again. */
  progressed?: boolean;
  hits?: readonly DeepJobHit[];
  triedSourceIds?: readonly string[];
  /** Pages charged for a wave that never started them: they become unread again. */
  untriedSourceIds?: readonly string[];
  readPages?: readonly DeepJobReadPage[];
  /** Pages that were tried and not read: why, so the owner sees an honest coverage note. */
  failedPages?: readonly { id: string; failureCode: string }[];
};

export type DeepJobOpenInput = {
  userId: string;
  origin: DeepResearchJobOrigin;
  requestKey: string;
  topic: string;
  questions: string[];
  threadId: string | null;
  focus: string | null;
  language: string | null;
  reportProvider: string | null;
  reportModel: string | null;
  chatUserMessageId: string | null;
  chatAssistantMessageId: string | null;
  planSlug: string | null;
  openTier: boolean;
  /** The owner is an administrator (a job of an admin may run while the feature is "Admins only"). */
  startedByAdmin: boolean;
  caps: DeepJobCaps;
  reserveMicroUsd: number;
  planState: DeepJobPlanState;
  now: Date;
  expiresAt: Date;
};

export type DeepJobOpenDecision =
  { refusal: DeepJobRefusal } | { refusal: null; input: DeepJobOpenInput };

/**
 * `existing` is true when a row with the same request key was already there (a replay or a race): nothing
 * was created and the caller decides from the row's own stage.
 */
export type DeepJobOpenResult =
  | { refusal: DeepJobRefusal; job: null; existing: false }
  | { refusal: null; job: ResearchJob; existing: boolean };

/** What the person chose for the moment the accepted limit is used up. */
export type DeepJobAtLimit = {
  choice: DeepResearchBudgetChoice;
  /** The second limit in customer price; null unless the choice is to continue to it. */
  secondLimitMicroUsd: number | null;
};

/** What the activation of a pending start writes once auth-service has said yes. */
export type DeepJobActivation = {
  jobId: string;
  billing: DeepResearchBillingKind;
  size: DeepResearchJobSize;
  priceMicroUsd: number;
  caps: DeepJobCaps;
  reserveMicroUsd: number;
  planSlug: string | null;
  openTier: boolean;
  /** The price rule auth-service admitted the job under; null = the older ones. */
  pricePolicyVersion: number | null;
  /** Kept for writing the report, out of reach of every search; absent = the older rules. */
  finalizationReserveMicroUsd?: number;
  /** The most each added option may spend; absent = the job has none. */
  optionCaps?: DeepJobOptionTerms[];
  /** What happens when the accepted limit is used up; absent = the job has no such limit. */
  atLimit?: DeepJobAtLimit;
  /** Days the report is kept, frozen at the start: 0 = never deleted; absent = the platform-wide number. */
  reportRetentionDays?: number;
  now: Date;
  expiresAt: Date;
};

export type DeepJobFinal = {
  job: ResearchJob;
  leaseToken: string;
  status: ResearchJobStatus;
  stopReason: DeepJobStopReason;
  /** Null when the job found nothing at all. */
  bundle: EvidenceBundle | null;
  errorMessage: string | null;
  now: Date;
};

export type DeepJobStepResult =
  | { step: DeepJobStep.CONTINUE; job: ResearchJob }
  | { step: DeepJobStep.STOP; job: ResearchJob; reason: DeepJobStopReason }
  | { step: DeepJobStep.BACKOFF; job: ResearchJob; delayMs: number }
  | { step: DeepJobStep.PAUSE; job: ResearchJob }
  | { step: DeepJobStep.PAUSE_FOR_OWNER; job: ResearchJob }
  | { step: DeepJobStep.LOST };

/** What one website allows: pages at once, and the least time between two starts (registry `deepWorker.perSite*`). */
export type DeepHostRule = { concurrency: number; delayMs: number };

/** What the worker's host gate tracks for one website. */
export type DeepHostState = { active: number; nextStartAt: number; waiting: Array<() => void> };

/** How a job paces, retries and gives up (registry keys `research.deepJob.*`). */
export type DeepJobRunLimits = {
  failuresBeforeBackoff: number;
  maxConsecutiveFailures: number;
  maxResumes: number;
  maxDryQueries: number;
  planRetryMs: number;
  pagesPhaseMs: number;
  termMinHosts: number;
  sliceQueries: number;
  derivedPerRefill: number;
  sitePerRefill: number;
  jobTtlMs: number;
  jobListLimit: number;
  sourcesShownLimit: number;
  /** How long a job that used its accepted limit waits for its owner. */
  budgetDecisionHours: number;
};

/** The worker container's limits (registry keys `research.deepWorker.*`) and the job-run limits, read once per slice. */
export type DeepWorkerLimits = DeepJobRunLimits & {
  jobsAtOnce: number;
  fetchesPerJob: number;
  fetchesTotal: number;
  headlessPageSharePercent: number;
  /** Host load (one-minute average, percent of the CPU cores) above which the worker starts no new work. */
  loadPausePercent: number;
  loadWaitMs: number;
  /** KB per second one job may download on average; 0 = no limit. */
  bandwidthKbPerSecPerJob: number;
  /** Pages of one website the worker reads at once, and the least time between two starts on it. */
  perSiteConcurrency: number;
  perSiteDelayMs: number;
  memoryPauseMb: number;
  memoryWaitMs: number;
  tickMs: number;
  leaseMs: number;
  sweepIntervalMs: number;
  backoffBaseMs: number;
  backoffMaxMs: number;
};

/** What one slice runs with: the job, who owns it, the settings and the prices. */
export type DeepJobSliceContext = {
  job: ResearchJob;
  leaseToken: string;
  settings: DeepJobSettings;
  /** The worker limits this slice runs under (one reading, so a slice never sees two values of a key). */
  limits: DeepWorkerLimits;
  prices: UnitCosts;
  startedAt: number;
};

export type DeepJobSearchPhase = {
  drySiteQueries: number;
  engines: Record<string, DeepEngineStats>;
  attempted: string[];
  /** Charged but never sent: given back. */
  untried: string[];
  hits: DeepJobHit[];
  /** Queries whose every result the job already had. */
  dryQueries: number;
  /** True when at least one query of the phase found something new. */
  foundSomething: boolean;
  failed: number;
  consecutiveFailures: number;
  cachedSearches: number;
  providersUsed: string[];
  rateLimited: boolean;
  /** The job's money cap left no room for the next query: searching ended, reading goes on. */
  moneyCapped: boolean;
  /** Time this phase waited behind OTHER jobs' searches; not counted against the job's time limit. */
  queuedMs: number;
  /** Result-page requests sent to the engines, and how many were answered (the coverage ledger). */
  requestsSent: number;
  requestsAnswered: number;
  /** What this phase's searches did, per language of the query. */
  languages: Record<string, DeepJobLanguageTally>;
  units: DeepJobSearchUnits;
  lost: boolean;
  stop: DeepJobStopReason | null;
};

export type DeepJobPhaseResult = {
  /** Null when the lease was lost: nothing more may be written. */
  job: ResearchJob | null;
  stop: DeepJobStopReason | null;
  rateLimited: boolean;
  /** True when there was nothing to read (no room, or no candidate left): the caller may end the job. */
  idle?: boolean;
};

/** After the queries are charged: either the slice already ended, or what to search. */
export type DeepJobSearchStage =
  | { result: DeepJobStepResult }
  | {
      result: null;
      context: DeepJobSliceContext;
      taken: string[];
      knownKeys: Set<string>;
      /** Empty unless this slice makes the job's academic round. */
      academic: ResearchPlatform[];
      /** True once per job: the topic also goes to the social vendor rows. */
      social: boolean;
      /** The social question of the last gap round, when it asked for one. */
      socialFollowUp: DeepSocialFollowUp | null;
      /** Sites ranked best so far (best first), for the free address-index sources; empty on a job's first slice. */
      seedHosts: string[];
    };

export type DeepJobView = {
  id: string;
  status: ResearchJobStatus;
  stopReason: string | null;
  topic: string;
  /** The title, or the topic when none was made. */
  title: string;
  languages: string[];
  hasReport: boolean;
  /** When the report is deleted; absent while the job runs and for a report kept without expiry. */
  reportExpiresAt?: string;
  /** Set when the report has no automatic expiry. */
  reportNeverExpires?: boolean;
  questions: string[];
  threadId: string | null;
  runId: string;
  cancelRequested: boolean;
  caps: DeepJobShownCaps;
  queriesUsed: number;
  pagesUsed: number;
  /** Pages tried (robots and policy refusals were never tried, so they are not counted here). */
  pagesAttempted: number;
  pagesRead: number;
  /** Pages that failed and were replaced by another page of the same kind. */
  pagesReplaced: number;
  /** Pages never tried because robots.txt or the domain policy refuses them. */
  pagesBlocked: number;
  /** Pages tried and not read (a replaced page is one of them). */
  pagesFailed: number;
  sourcesFound: number;
  failedQueries: number;
  // No cost, search or fetch counts here: the job view is the OWNER's (plan 6.4 item 6); admin tables read the row.
  activeSeconds: number;
  /** Set while the job waits for the search providers to answer again. */
  waitingUntil: string | null;
  origin: DeepResearchJobOrigin;
  size: DeepResearchJobSize;
  billing: DeepResearchBillingKind;
  priceMicroUsd: number;
  stage: string | null;
  language: string | null;
  focus: string | null;
  /** The chat model that writes the report, as the owner picked it. */
  reportModel: { provider: string; model: string } | null;
  /** 1 = next to run; null once the job is not waiting for a slot. */
  queuePosition: number | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  /** Present only while the job is paused. */
  pause?: DeepResearchPause;
  /** On one job's detail only: see `DeepOwnerPauseView`. */
  canPause?: boolean;
  pauseRequested?: boolean;
  expiresAt?: string;
};

/** One source of a finished or running job, as its owner reads it. */
export type DeepJobSourceView = {
  id: string;
  url: string;
  host: string;
  title: string | null;
  sourceType: ResearchSourceType;
  language: string | null;
  readRoute: ResearchReadRoute;
  /** Null unless the label is not UNKNOWN and has a recorded source. */
  ownershipLabel: ResearchOwnershipLabel | null;
  ownershipSource: string | null;
  /** True when the page text was read; false when only a snippet or nothing was. */
  read: boolean;
  failureCode: string | null;
  citationIndex: number | null;
};

export type DeepJobListMeta = { total: number; page: number; limit: number; totalPages: number };

/** The shared paginated shape. */
export type DeepJobListResult = { data: DeepJobView[]; meta: DeepJobListMeta };

export type DeepJobDetail = DeepJobView & {
  bundle: EvidenceBundle | null;
  report: DeepJobReport | null;
  /** The report the owner's chat model wrote, as Markdown. Null until one arrives. */
  reportMarkdown: string | null;
  reportWordCount: number | null;
  sources: DeepJobSourceView[];
  /** The owner's money, for a job of the price rule with an accepted limit. Null = it could not be read now. */
  money?: DeepResearchMoneyView | null;
  /** True while the owner's privacy consent still counts and can be withdrawn. */
  consentActive?: boolean;
};

export type DeepJobReportParagraph = {
  text: string;
  /** `index` values of the report's sources; never empty. */
  sources: number[];
};

export type DeepJobReportSection = {
  heading: string;
  paragraphs: DeepJobReportParagraph[];
};

export type DeepJobReportSource = {
  index: number;
  title: string;
  url: string;
};

export type DeepJobReportContent = {
  sections: DeepJobReportSection[];
  /** Only the cited sources, each one a source the job collected. */
  sources: DeepJobReportSource[];
};

export type DeepJobReport =
  | { status: DeepJobReportStatus.WRITING }
  | { status: DeepJobReportStatus.UNAVAILABLE }
  | ({
      status: DeepJobReportStatus.READY;
      model: string;
      generatedAt: string;
    } & DeepJobReportContent);

export type DeepJobEligibility = {
  available: boolean;
  /** The person has a job to open: its history stays reachable when they may start no new one. */
  hasHistory?: boolean;
  reason: DeepJobRefusal | null;
  caps: DeepJobShownCaps | null;
  /** What a start with no choices runs under (the page left as is, and chat): the registry defaults, lowered by the same bounds. */
  startCaps: DeepJobShownCaps | null;
  /** Null for an administrator: no monthly count. */
  monthlyJobs: number | null;
  jobsUsedThisMonth: number;
  /** False when no unit price is set, so every internal estimate is 0. */
  pricesSet: boolean;
  /** What auth-service says the user has left; null when it could not be asked. */
  allowance: DeepJobShownAllowance | null;
  /** Jobs waiting for a slot, platform-wide. */
  queueLength: number;
  /** Jobs running now, platform-wide. */
  running: number;
  /** The switch's state, told to administrators only so a non-admin never learns it (null for everyone else). */
  availability: DeepResearchAvailability | null;
  /** True: a flagged question needs consent, and the page may offer a voice start. */
  disclosureCheck: boolean;
};

export type DeepJobAdminUsage = {
  activeJobs: number;
  queuedJobs: number;
  jobsToday: number;
  monthCostMicroUsd: number;
};

/** The job worker's last sign of life, for the readiness list. */
export type DeepJobWorkerState = { seenAt: string | null; alive: boolean };

export type DeepJobAdminView = {
  settings: DeepJobSettings;
  /** The switch's three-state reading of `enabled` and `adminPreview`. */
  availability: DeepResearchAvailability;
  worker: DeepJobWorkerState;
  plans: DeepJobPlan[];
  usage: DeepJobAdminUsage;
  planDefaults: DeepJobPlanDefaults;
};

/** One row of the id-and-total query behind the jobs list. */

/** A page of the caller's jobs and how many match in all. */
export type DeepJobListPage = { rows: ResearchJob[]; total: number };

/** The report a job view shows: the stored one, or the source list built at read time. */
export interface DeepJobReportView {
  reportMarkdown: string | null;
  reportWordCount: number | null;
}

/** The activation columns only some price rules write. */
export type DeepJobRuleFields = Pick<
  DeepJobActivation,
  'optionCaps' | 'finalizationReserveMicroUsd' | 'reportRetentionDays'
>;
