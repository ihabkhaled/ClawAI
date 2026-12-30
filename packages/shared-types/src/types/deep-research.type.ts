import type {
  DeepResearchAdmissionOutcome,
  DeepResearchAdmissionReason,
  DeepResearchJobSize,
  DeepResearchOwnershipLabel,
  DeepResearchReadRoute,
  DeepResearchReportOutcome,
  DeepResearchSettlement,
  DeepResearchSourceType,
} from '../enums/deep-research.enum';
import type {
  DeepResearchEligibilityReason,
  DeepResearchPriceLineKey,
  DeepResearchSettleCause,
} from '../enums/deep-research-pricing.enum';
import type { DeepResearchOptionCap, DeepResearchQuoteLine } from './deep-research-pricing.type';

/** Plan numbers for Deep research. `null` = no cap, `0` = the plan has none. */
export type DeepResearchPlanLimits = {
  /** Jobs per UTC calendar month included in the plan. */
  deepResearchJobsPerMonth: number | null;
  deepResearchJobSize: DeepResearchJobSize;
  /**
   * The most one included job may spend on search and page reading, micro-USD. null = the plan sets none
   * (the research-service bounds row, if any, is the fallback). An administrator is never capped.
   */
  deepResearchMaxCostMicroUsdPerJob: number | null;
};

/**
 * What a user may pick when they buy one extra Deep research with a budget (ADR-311). Every number is an
 * auth-service registry setting; the page and chat draw them from here and never hardcode a range.
 */
export type DeepResearchBudgetTerms = {
  minMicroUsd: number;
  maxMicroUsd: number;
  /**
   * The amount the picker opens on: the low end of the range. It reaches customers, so it never follows a
   * plan's internal per-job cap, and no fee or margin travels beside it.
   */
  defaultMicroUsd: number;
};

/** What a user has left this month. `limit` and `remaining` are null when there is no cap. */
export type DeepResearchAllowanceSnapshot = {
  size: DeepResearchJobSize;
  limit: number | null;
  used: number;
  remaining: number | null;
  /** Price of one job above the monthly count, in micro-USD. */
  priceMicroUsd: number;
  creditAvailableMicroUsd: number;
  /** Administrators are never counted or charged. */
  exempt: boolean;
  /** Why a job could not start now, when it could not. */
  blockedBy: DeepResearchAdmissionReason | null;
  /**
   * What one included job may spend, micro-USD; null = no cap set. Internal: research-service bounds the job
   * with it and removes it from every answer to a customer.
   */
  maxCostMicroUsdPerJob?: number | null;
  /** The range of a bought budget. Absent from an older auth-service. */
  budget?: DeepResearchBudgetTerms;
};

/** research-service to auth-service. Idempotent on `(userId, requestId)`. */
export type DeepResearchAdmissionRequest = {
  userId: string;
  requestId: string;
  /** The user saw the price of this one job and agreed. */
  confirmedPaid: boolean;
  /**
   * Buy this job with a budget (micro-USD) instead of the flat price: the budget is taken from credit, the job
   * may spend it less the margin, and what it did not use is returned when the job ends. Never counted
   * against the monthly count. Out of the range the registry allows: refused BUDGET_OUT_OF_RANGE.
   */
  budgetMicroUsd?: number;
  /** The newest price rule the caller can run. Absent = only the older ones. */
  pricePolicyVersion?: number;
  /** The options the user added, at the price they saw. They are part of the budget, never on top of it. */
  options?: DeepResearchQuoteLine[];
};

export type DeepResearchAdmissionResult = {
  outcome: DeepResearchAdmissionOutcome;
  reason: DeepResearchAdmissionReason | null;
  size: DeepResearchJobSize;
  priceMicroUsd: number;
  limit: number | null;
  used: number;
  remaining: number | null;
  creditAvailableMicroUsd: number;
  /**
   * The most this job may spend on search and page reading, micro-USD: the plan's per-job cap, or for a bought
   * budget the budget less the margin. null = no cap from auth-service (an administrator, or a plan with none).
   */
  maxCostMicroUsd?: number | null;
  /** The budget held for this job, when it was bought with one; null otherwise. */
  budgetMicroUsd?: number | null;
  /** The range a buyer may pick from; present so the consent answer can open the picker. */
  budget?: DeepResearchBudgetTerms;
  /** The price rule this job runs by. Absent = the older ones. */
  pricePolicyVersion?: number;
  /** Why a job under a newer rule did not start, in that rule's own words. */
  eligibility?: DeepResearchEligibilityReason;
  /** The most each added option may spend; the rest of `maxCostMicroUsd` is the job's own. Internal. */
  optionCaps?: DeepResearchOptionCap[];
};

/** What one priced part of a job did. Facts only: auth-service turns them into an amount. Internal. */
export type DeepResearchLineFacts = {
  key: DeepResearchPriceLineKey;
  /** Billable cost to the platform, micro-USD: no failed, unknown, duplicate or repeated-by-our-fault call. */
  usedCostMicroUsd: number;
  /** At least one call of this part really ran, or it was answered from cache. */
  ran: boolean;
  /** Units that count: planned, less the ones the user or the user's limit cut. */
  countedUnits: number;
  /** Units a provider really answered. "Searched and found nothing" is done. */
  doneUnits: number;
};

export type DeepResearchSettleRequest = {
  userId: string;
  requestId: string;
  settlement: DeepResearchSettlement;
  /**
   * What the job cost the platform, micro-USD, sent with CONSUME. A bought budget gets back what the job did
   * not use (budget less this plus the margin). Ignored for an included job. Absent = nothing is returned.
   */
  spentMicroUsd?: number;
  /** The price rule the caller settles under, sent only for a rule newer than the first. */
  pricePolicyVersion?: number;
  /** Why the job ended and what each part used. A CONSUME under a newer rule is refused without both. */
  cause?: DeepResearchSettleCause;
  lines?: DeepResearchLineFacts[];
  /** ISO 8601: when the owner's cancel took effect. */
  cancelledAt?: string;
};

/** The chat model that writes a job's report. */
export type DeepResearchReportModel = {
  provider: string;
  model: string;
};

/** One source as the report writer sees it. `note` and `excerpt` are untrusted web text. */
export type DeepResearchEvidenceSource = {
  /** The citation number; the only way a report may name a source. */
  index: number;
  url: string;
  host: string;
  title: string | null;
  note: string | null;
  excerpt: string | null;
  sourceType: DeepResearchSourceType;
  language: string | null;
  country: string | null;
  readRoute: DeepResearchReadRoute;
  ownershipLabel: DeepResearchOwnershipLabel;
  publishedAt: string | null;
  /** Code-computed: the lower-numbered source this one mostly repeats. Never web text. */
  sameOriginAs?: number;
};

/** What the owner is told about the job's own reading. */
export type DeepResearchCoverage = {
  searches: number;
  linksSeen: number;
  pagesRead: number;
  pagesNotOpened: number;
  languages: string[];
  /** What happened per planned language; absent on an older job. */
  languageOutcomes?: Array<{ language: string; outcome: DeepResearchLanguageOutcome }>;
};

/** A failed search is never "nothing exists". */
export type DeepResearchLanguageOutcome =
  'USEFUL' | 'NOTHING_FOUND' | 'SEARCH_FAILED' | 'NOT_SEARCHED';

/** Everything chat-service needs to write one report. */
export type DeepResearchEvidence = {
  jobId: string;
  topic: string;
  focus: string | null;
  /** BCP 47 tag of the language the report is written in. */
  language: string;
  /** The plan's job size, which sets the report length (A8). Absent from an older research-service. */
  size?: DeepResearchJobSize;
  subQuestions: string[];
  sources: DeepResearchEvidenceSource[];
  coverage: DeepResearchCoverage;
  model: DeepResearchReportModel | null;
  threadId: string | null;
  assistantMessageId: string | null;
  /** The finished report, once there is one; what a new chat about the job is opened with. */
  reportMarkdown?: string;
  /** The job's price rule; absent for a job that follows the old rule. */
  pricePolicyVersion?: number;
};

/** chat-service to research-service, once per job. */
export type DeepResearchReportWriteback = {
  userId: string;
  outcome: DeepResearchReportOutcome;
  markdown?: string;
  provider?: string;
  model?: string;
  wordCount?: number;
  /** The text ends early (a limit or a failed section) but is worth keeping. */
  partial?: boolean;
};
