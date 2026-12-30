import { type Prisma, ResearchJobStatus } from '../../../generated/prisma';
import { DEEP_DASHBOARD_MS_PER_SECOND } from '../constants/deep-dashboard.constants';
import { removedByOwner } from './deep-job-removal.utility';
import { availabilityOf } from './deep-research-availability.utility';
import type {
  DeepAdminJobRow,
  DeepDashboardOverview,
  DeepDashboardPlanRow,
  DeepOverviewInputs,
  DeepRatio,
} from '../types/deep-dashboard.types';
import type { adminJobSelect } from './deep-dashboard-query.utility';

export const emptyStatusCounts = (): Record<ResearchJobStatus, number> => ({
  [ResearchJobStatus.QUEUED]: 0,
  [ResearchJobStatus.RUNNING]: 0,
  [ResearchJobStatus.WRITING]: 0,
  [ResearchJobStatus.COMPLETED]: 0,
  [ResearchJobStatus.COMPLETED_PARTIAL]: 0,
  [ResearchJobStatus.CANCELLED]: 0,
  [ResearchJobStatus.FAILED]: 0,
  // Declared ahead of use: no job holds these yet, so they count 0 and the dashboard page shows none of them.
  [ResearchJobStatus.PAUSED_BUDGET]: 0,
  [ResearchJobStatus.EXTENDING]: 0,
  [ResearchJobStatus.PAUSED_OWNER]: 0,
  [ResearchJobStatus.WAITING_REMOTE]: 0,
});

/** part / whole, or null when the whole is 0 (no data is not 0%). */
export const ratio = (part: number, whole: number): DeepRatio =>
  whole > 0 ? Math.min(1, part / whole) : null;

/** Per-status totals and per-plan rows from the grouped counts. */
export function foldStatusCounts(
  rows: readonly { planSlug: string | null; status: ResearchJobStatus; count: number }[],
): { byStatus: Record<ResearchJobStatus, number>; byPlan: DeepDashboardPlanRow[]; total: number } {
  const byStatus = emptyStatusCounts();
  const plans = new Map<string | null, DeepDashboardPlanRow>();
  let total = 0;
  for (const row of rows) {
    byStatus[row.status] += row.count;
    total += row.count;
    const plan = plans.get(row.planSlug) ?? {
      planSlug: row.planSlug,
      total: 0,
      byStatus: emptyStatusCounts(),
    };
    plan.byStatus[row.status] += row.count;
    plan.total += row.count;
    plans.set(row.planSlug, plan);
  }
  const byPlan = [...plans.values()].sort((a, b) => b.total - a.total);
  return { byStatus, byPlan, total };
}

/**
 * Of the jobs that ended on their own account (a cancel is the user's act): the share that delivered with gaps
 * and the share that failed, and K3 (delivered / ended).
 */
export function endedShares(byStatus: Record<ResearchJobStatus, number>): {
  partialShare: DeepRatio;
  failedShare: DeepRatio;
  k3: DeepRatio;
} {
  const delivered = byStatus.COMPLETED + byStatus.COMPLETED_PARTIAL;
  const ended = delivered + byStatus.FAILED;
  return {
    partialShare: ratio(byStatus.COMPLETED_PARTIAL, ended),
    failedShare: ratio(byStatus.FAILED, ended),
    k3: ratio(delivered, ended),
  };
}

export const waitSeconds = (since: Date | null, now: Date): number | null =>
  since === null
    ? null
    : Math.max(0, Math.round((now.getTime() - since.getTime()) / DEEP_DASHBOARD_MS_PER_SECOND));

type SelectedJob = Prisma.ResearchJobGetPayload<{ select: typeof adminJobSelect }>;

/** The table row: counters and codes only, money as plain numbers. */
export function toAdminJobRow(job: SelectedJob): DeepAdminJobRow {
  return {
    id: job.id,
    userId: job.userId,
    status: job.status,
    stopReason: job.stopReason,
    planSlug: job.planSlug,
    origin: job.origin,
    size: job.size,
    billing: job.billing,
    language: job.language,
    stage: job.stage,
    pagesAttempted: job.pagesAttempted,
    pagesRead: job.pagesRead,
    sourcesFound: job.sourcesFound,
    searchCalls: job.searchCalls,
    queriesUsed: job.queriesUsed,
    activeMs: job.activeMs,
    costMicroUsd: Number(job.costMicroUsd),
    vendorCostMicroUsd: Number(job.vendorCostMicroUsd),
    priceMicroUsd: Number(job.priceMicroUsd),
    removedByOwner: removedByOwner(job),
    createdAt: job.createdAt.toISOString(),
    finishedAt: job.finishedAt === null ? null : job.finishedAt.toISOString(),
  };
}

/** The overview from what was read: shares, ratios and the window, with no further reads. */
export function buildOverview(
  windowDays: number,
  from: Date,
  now: Date,
  data: DeepOverviewInputs,
): DeepDashboardOverview {
  const folded = foldStatusCounts(data.grouped);
  const shares = endedShares(folded.byStatus);
  const { coverage } = data;
  return {
    windowDays,
    from: from.toISOString(),
    generatedAt: now.toISOString(),
    switches: {
      enabled: data.settings.enabled,
      availability: availabilityOf(data.settings),
      platformJobsPerDay: data.settings.platformJobsPerDay,
      jobsToday: data.usage.jobsToday,
      platformMonthlyBudgetMicroUsd: data.settings.platformMonthlyBudgetMicroUsd,
      monthCostMicroUsd: data.usage.monthCostMicroUsd,
    },
    queue: {
      queued: data.queue.queued,
      running: data.queue.running,
      writing: data.queue.writing,
      oldestQueuedWaitSeconds: waitSeconds(data.queue.oldestQueuedAt, now),
    },
    jobs: {
      total: folded.total,
      byStatus: folded.byStatus,
      byPlan: folded.byPlan,
      partialShare: shares.partialShare,
      failedShare: shares.failedShare,
    },
    measures: {
      k1PageSuccess: ratio(coverage.pagesRead, coverage.pagesAttempted),
      k2SearchSuccess: ratio(coverage.searchesAnswered, coverage.searchesSent),
      k3JobSuccess: shares.k3,
      pagesAttempted: coverage.pagesAttempted,
      pagesRead: coverage.pagesRead,
      pagesReplaced: coverage.pagesReplaced,
      pagesBlocked: coverage.pagesBlocked,
      searchesSent: coverage.searchesSent,
      searchesAnswered: coverage.searchesAnswered,
    },
    failedSources: data.failed,
    readRoutes: data.routes,
    spend: {
      vendorToday: data.vendorToday,
      windowCostMicroUsd: coverage.costMicroUsd,
      windowVendorCostMicroUsd: coverage.vendorCostMicroUsd,
    },
    refunds: data.refunds,
  };
}
