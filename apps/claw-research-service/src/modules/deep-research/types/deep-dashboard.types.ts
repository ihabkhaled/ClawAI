import type { Prisma, ResearchJobStatus } from '../../../generated/prisma';
import type { adminJobSelect } from '../utilities/deep-dashboard-query.utility';
import type { DeepResearchAvailability } from '../enums/deep-research-availability.enum';
import type { DeepVendorSpendSource } from '../enums/deep-vendor-spend-source.enum';

/** A ratio from 0 to 1, or null while there is nothing to divide by. */
export type DeepRatio = number | null;

export type DeepDashboardSwitches = {
  /** On for everyone. False means no job starts for a non-admin and a running one stops at its next slice. */
  enabled: boolean;
  /** Off, Admins only or Everyone. */
  availability: DeepResearchAvailability;
  platformJobsPerDay: number;
  jobsToday: number;
  platformMonthlyBudgetMicroUsd: number | null;
  monthCostMicroUsd: number;
};

export type DeepDashboardQueue = {
  queued: number;
  running: number;
  writing: number;
  /** Seconds the oldest waiting job has waited; null while nothing waits. */
  oldestQueuedWaitSeconds: number | null;
};

export type DeepDashboardPlanRow = {
  planSlug: string | null;
  total: number;
  byStatus: Record<ResearchJobStatus, number>;
};

export type DeepDashboardMeasures = {
  /** K1: pages read with text / pages attempted. */
  k1PageSuccess: DeepRatio;
  /** K2: searches answered / searches sent. */
  k2SearchSuccess: DeepRatio;
  /** K3: jobs that delivered a report / jobs that ended (a cancel is the user's act, so it is left out). */
  k3JobSuccess: DeepRatio;
  pagesAttempted: number;
  pagesRead: number;
  pagesReplaced: number;
  pagesBlocked: number;
  searchesSent: number;
  searchesAnswered: number;
};

export type DeepDashboardCount = { code: string; count: number };

export type DeepVendorDaySpend = {
  spentMicroUsd: number;
  /** The platform's daily cap on vendor reads; null while none is configured or readable. */
  capMicroUsd: number | null;
  source: DeepVendorSpendSource;
};

export type DeepDashboardRefunds = {
  /** Jobs whose count (and price) went back to the owner. */
  jobs: number;
  /** Paid jobs among them. */
  paidJobs: number;
  paidValueMicroUsd: number;
};

export type DeepDashboardOverview = {
  windowDays: number;
  from: string;
  generatedAt: string;
  switches: DeepDashboardSwitches;
  queue: DeepDashboardQueue;
  jobs: {
    total: number;
    byStatus: Record<ResearchJobStatus, number>;
    byPlan: DeepDashboardPlanRow[];
    partialShare: DeepRatio;
    failedShare: DeepRatio;
  };
  measures: DeepDashboardMeasures;
  failedSources: DeepDashboardCount[];
  readRoutes: DeepDashboardCount[];
  spend: {
    vendorToday: DeepVendorDaySpend;
    windowCostMicroUsd: number;
    windowVendorCostMicroUsd: number;
  };
  refunds: DeepDashboardRefunds;
};

/** One job as an administrator sees it: metadata only. Never the question, the report or a source. */
export type DeepAdminJobRow = {
  id: string;
  userId: string;
  status: ResearchJobStatus;
  stopReason: string | null;
  planSlug: string | null;
  origin: string;
  size: string;
  billing: string;
  language: string | null;
  stage: string | null;
  pagesAttempted: number;
  pagesRead: number;
  sourcesFound: number;
  searchCalls: number;
  queriesUsed: number;
  activeMs: number;
  costMicroUsd: number;
  vendorCostMicroUsd: number;
  priceMicroUsd: number;
  removedByOwner: boolean;
  createdAt: string;
  finishedAt: string | null;
};

export type DeepAdminJobsPage = {
  data: DeepAdminJobRow[];
  meta: { total: number; page: number; limit: number; totalPages: number };
};

export type DeepStatusPlanCount = {
  planSlug: string | null;
  status: ResearchJobStatus;
  count: number;
};

export type DeepCoverageTotals = {
  pagesAttempted: number;
  pagesRead: number;
  pagesReplaced: number;
  pagesBlocked: number;
  searchesSent: number;
  searchesAnswered: number;
  costMicroUsd: number;
  vendorCostMicroUsd: number;
};

export type DeepQueueCounts = {
  queued: number;
  running: number;
  writing: number;
  oldestQueuedAt: Date | null;
};

/** What the overview is made of, read in one go. */
export type DeepOverviewInputs = {
  settings: DeepDashboardSwitchesInput;
  usage: { jobsToday: number; monthCostMicroUsd: number };
  queue: DeepQueueCounts;
  grouped: DeepStatusPlanCount[];
  coverage: DeepCoverageTotals;
  failed: DeepDashboardCount[];
  routes: DeepDashboardCount[];
  refunds: DeepDashboardRefunds;
  vendorToday: DeepVendorDaySpend;
};

export type DeepDashboardSwitchesInput = {
  enabled: boolean;
  adminPreview: boolean;
  platformJobsPerDay: number;
  platformMonthlyBudgetMicroUsd: number | null;
};

export type DeepAdminJobsPageRows = {
  rows: Prisma.ResearchJobGetPayload<{ select: typeof adminJobSelect }>[];
  total: number;
};

/** One read of every Deep research gauge; a null value is "no data" and its series is left out. */
export type DeepGaugeSnapshot = {
  waiting: number;
  running: number;
  writing: number;
  oldestQueuedSeconds: number | null;
  oldestDueSeconds: number | null;
  oldestUnsettledSeconds: number | null;
  unknownPriceRule: number;
  providersOutOfCredit: number;
  databaseSizeBytes: number;
  pagesAttempted7d: number;
  searchesSent7d: number;
  jobsEnded7d: number;
  k1PageSuccess7d: number | null;
  k2SearchSuccess7d: number | null;
  k3JobSuccess7d: number | null;
} & DeepGaugeAlertCounts;

/** The counts behind the single-job alerts. */
export type DeepGaugeAlertCounts = {
  stuckJobs: number;
  overspentJobs: number;
  underSuccessLineJobs: number;
  platformFaultRefunds: number;
};

/** When a job is worth an alert (`research.deepAlerts.*`). */
export type DeepAlertThresholds = {
  stuckAfterMinutes: number;
  overspendTolerancePercent: number;
  successLinePercent: number;
  windowHours: number;
};
