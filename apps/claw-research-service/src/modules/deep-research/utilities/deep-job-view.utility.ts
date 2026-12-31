import type {
  DeepResearchAllowanceSnapshot,
  DeepResearchBillingKind,
  DeepResearchJobOrigin,
  DeepResearchJobSize,
} from '@claw/shared-types';

import {
  type ResearchJob,
  type ResearchJobConfig,
  type ResearchJobPlanLimit,
  ResearchJobStatus,
} from '../../../generated/prisma';
import { DeepJobReportStatus } from '../enums/deep-job-report-status.enum';
import { DEEP_JOB_DEFAULT_SETTINGS } from '../constants/deep-research.constants';
import { deepJobBoundsOf } from './deep-job-bounds.utility';
import { pauseOf } from './deep-job-money.utility';
import { ACTIVE_JOB_STATUSES } from './deep-job-queries.utility';
import { implementsPricePolicy } from './deep-price-policy.utility';
import type { DeepDiscoveryTunables } from '../types/deep-discovery.types';
import type {
  DeepJobCaps,
  DeepJobPlan,
  DeepJobSettings,
  DeepJobShownAllowance,
  DeepJobShownCaps,
  DeepJobView,
} from '../types/deep-research.types';

const MS_PER_SECOND = 1000;

const numberOrNull = (value: bigint | null): number | null =>
  value === null ? null : Number(value);

const isoOrNull = (value: Date | null): string | null => value?.toISOString() ?? null;

/** A job that is not over: waiting, running, paused or having its report written (WRITING counts, ADR-307). */
export const isActiveStatus = (status: ResearchJobStatus): boolean =>
  ACTIVE_JOB_STATUSES.includes(status);

/** A written report exists: the Markdown from the owner's chat model, or the older stored summary. */
export const hasWrittenReport = (job: ResearchJob): boolean =>
  job.reportMarkdown !== null ||
  (typeof job.report === 'object' &&
    job.report !== null &&
    'status' in job.report &&
    job.report['status'] === DeepJobReportStatus.READY);

/** 1 for the next job to run; null when the job is not waiting for a slot. */
export function queuePositionOf(queuedInOrder: readonly string[], jobId: string): number | null {
  const index = queuedInOrder.indexOf(jobId);
  return index < 0 ? null : index + 1;
}

/** The limits as a customer is shown them: what the job may spend stays inside the services. */
export function shownCapsOf(caps: DeepJobCaps): DeepJobShownCaps {
  return { maxQueries: caps.maxQueries, maxPages: caps.maxPages, maxMinutes: caps.maxMinutes };
}

/** auth-service's snapshot as a customer is shown it: without the per-job spending cap, which stays internal. */
export function shownAllowanceOf(snapshot: DeepResearchAllowanceSnapshot): DeepJobShownAllowance {
  const { maxCostMicroUsdPerJob: _internalCap, ...shown } = snapshot;
  return shown;
}

/**
 * The caps the job REALLY runs under: with the registry numbers at hand, the lower of what was saved on the job and
 * what its size allows now (the very bound the worker enforces); without them, what was saved on the job.
 */
/** A job of a price rule this image does not run shows the limits it was started with, never recomputed ones. */
function capsOf(
  job: ResearchJob,
  tunables: DeepDiscoveryTunables | undefined,
): DeepJobView['caps'] {
  if (tunables === undefined || !implementsPricePolicy(job.pricePolicyVersion)) {
    return {
      maxQueries: job.maxQueries,
      maxPages: job.maxPages,
      maxMinutes: job.maxMinutes,
    };
  }
  const bounds = deepJobBoundsOf(job, tunables);
  return {
    maxQueries: bounds.maxQueries,
    maxPages: bounds.maxPages,
    maxMinutes: bounds.maxMinutes,
  };
}

/** How long a finished job's report stays; nothing while it runs, or before the date is given. */
function expiryOf(job: ResearchJob): Pick<DeepJobView, 'reportExpiresAt' | 'reportNeverExpires'> {
  if (job.finishedAt === null) {
    return {};
  }
  if (job.reportRetentionDays === 0) {
    return { reportNeverExpires: true };
  }
  return job.reportExpiresAt instanceof Date
    ? { reportExpiresAt: job.reportExpiresAt.toISOString() }
    : {};
}

/** What the owner sees: no lease, no query queue and no spending cap. `queuePosition` is 1 for the next job to run. */
export function toJobView(
  job: ResearchJob,
  now: Date,
  queuePosition: number | null = null,
  tunables?: DeepDiscoveryTunables,
): DeepJobView {
  const waiting = isActiveStatus(job.status) && job.leaseToken === null && job.nextRunAt > now;
  const pause = pauseOf(job);
  return {
    id: job.id,
    status: job.status,
    stopReason: job.stopReason,
    topic: job.topic,
    title: job.title ?? job.topic,
    languages: [...job.languages],
    hasReport: hasWrittenReport(job),
    questions: [...job.questions],
    threadId: job.threadId,
    runId: job.runId,
    cancelRequested: job.cancelRequested,
    caps: capsOf(job, tunables),
    queriesUsed: job.queriesUsed,
    pagesUsed: job.pagesUsed,
    pagesAttempted: job.pagesAttempted,
    pagesRead: job.pagesRead,
    pagesReplaced: job.pagesReplaced,
    pagesBlocked: job.pagesBlocked,
    pagesFailed: Math.max(0, job.pagesAttempted - job.pagesRead),
    sourcesFound: job.sourcesFound,
    failedQueries: job.failedQueries,
    activeSeconds: Math.round(job.activeMs / MS_PER_SECOND),
    waitingUntil: waiting ? job.nextRunAt.toISOString() : null,
    origin: job.origin as DeepResearchJobOrigin,
    size: job.size as DeepResearchJobSize,
    billing: job.billing as DeepResearchBillingKind,
    priceMicroUsd: Number(job.priceMicroUsd),
    stage: job.stage,
    language: job.language,
    focus: job.focus,
    reportModel:
      job.reportProvider === null || job.reportModel === null
        ? null
        : { provider: job.reportProvider, model: job.reportModel },
    queuePosition: job.status === ResearchJobStatus.QUEUED ? queuePosition : null,
    createdAt: job.createdAt.toISOString(),
    startedAt: isoOrNull(job.startedAt),
    finishedAt: isoOrNull(job.finishedAt),
    ...(pause === null ? {} : { pause }),
    ...expiryOf(job),
  };
}

export function toDeepSettings(row: ResearchJobConfig | null): DeepJobSettings {
  if (row === null) {
    return { ...DEEP_JOB_DEFAULT_SETTINGS };
  }
  // A row nobody has saved (no admin id) still holds the old column defaults: it reads as the ceilings, so it never
  // clamps below a size. A row an admin saved keeps exactly what they saved.
  const untouched = row.updatedBy === null;
  return {
    enabled: row.enabled,
    adminPreview: row.adminPreview,
    maxConcurrentJobs: row.maxConcurrentJobs,
    maxQueuedJobs: row.maxQueuedJobs,
    maxActiveJobsPerUser: row.maxActiveJobsPerUser,
    platformJobsPerDay: row.platformJobsPerDay,
    platformMonthlyBudgetMicroUsd: numberOrNull(row.platformMonthlyBudgetMicroUsd),
    maxQueriesPerJob: untouched ? DEEP_JOB_DEFAULT_SETTINGS.maxQueriesPerJob : row.maxQueriesPerJob,
    maxPagesPerJob: untouched ? DEEP_JOB_DEFAULT_SETTINGS.maxPagesPerJob : row.maxPagesPerJob,
    maxMinutesPerJob: untouched ? DEEP_JOB_DEFAULT_SETTINGS.maxMinutesPerJob : row.maxMinutesPerJob,
    searchIntervalMs: row.searchIntervalMs,
    updatedBy: row.updatedBy,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toDeepPlan(row: ResearchJobPlanLimit): DeepJobPlan {
  return {
    planSlug: row.planSlug,
    monthlyJobs: row.monthlyJobs,
    maxQueries: row.maxQueries,
    maxPages: row.maxPages,
    maxMinutes: row.maxMinutes,
    maxCostMicroUsd: numberOrNull(row.maxCostMicroUsd),
  };
}
