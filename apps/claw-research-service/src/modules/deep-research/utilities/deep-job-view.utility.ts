import type {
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
import type { DeepJobPlan, DeepJobSettings, DeepJobView } from '../types/deep-research.types';

const MS_PER_SECOND = 1000;

const numberOrNull = (value: bigint | null): number | null =>
  value === null ? null : Number(value);

const isoOrNull = (value: Date | null): string | null => value?.toISOString() ?? null;

/** A job that is not over: waiting, running or having its report written (WRITING counts, ADR-307). */
export const isActiveStatus = (status: ResearchJobStatus): boolean =>
  status === ResearchJobStatus.QUEUED ||
  status === ResearchJobStatus.RUNNING ||
  status === ResearchJobStatus.WRITING;

/** A written report exists: the Markdown from the owner's chat model, or the older stored summary. */
export const hasWrittenReport = (job: ResearchJob): boolean =>
  job.reportMarkdown !== null ||
  (typeof job.report === 'object' &&
    job.report !== null &&
    !Array.isArray(job.report) &&
    job.report['status'] === DeepJobReportStatus.READY);

/** 1 for the next job to run; null when the job is not waiting for a slot. */
export function queuePositionOf(queuedInOrder: readonly string[], jobId: string): number | null {
  const index = queuedInOrder.indexOf(jobId);
  return index < 0 ? null : index + 1;
}

/** What the owner sees: no lease and no query queue. `queuePosition` is 1 for the next job to run. */
export function toJobView(
  job: ResearchJob,
  now: Date,
  queuePosition: number | null = null,
): DeepJobView {
  const waiting = isActiveStatus(job.status) && job.leaseToken === null && job.nextRunAt > now;
  return {
    id: job.id,
    status: job.status,
    stopReason: job.stopReason,
    topic: job.topic,
    title: job.title ?? job.topic,
    languages: job.languages,
    hasReport: hasWrittenReport(job),
    questions: job.questions,
    threadId: job.threadId,
    runId: job.runId,
    cancelRequested: job.cancelRequested,
    caps: {
      maxQueries: job.maxQueries,
      maxPages: job.maxPages,
      maxMinutes: job.maxMinutes,
      maxCostMicroUsd: numberOrNull(job.maxCostMicroUsd),
    },
    queriesUsed: job.queriesUsed,
    pagesUsed: job.pagesUsed,
    pagesRead: job.pagesRead,
    sourcesFound: job.sourcesFound,
    failedQueries: job.failedQueries,
    searchCalls: job.searchCalls,
    pageFetches: job.pageFetches,
    costMicroUsd: Number(job.costMicroUsd),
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
  };
}

export function toDeepSettings(row: ResearchJobConfig | null): DeepJobSettings {
  if (row === null) {
    return { ...DEEP_JOB_DEFAULT_SETTINGS };
  }
  return {
    enabled: row.enabled,
    adminPreview: row.adminPreview,
    maxConcurrentJobs: row.maxConcurrentJobs,
    maxQueuedJobs: row.maxQueuedJobs,
    maxActiveJobsPerUser: row.maxActiveJobsPerUser,
    platformJobsPerDay: row.platformJobsPerDay,
    platformMonthlyBudgetMicroUsd: numberOrNull(row.platformMonthlyBudgetMicroUsd),
    maxQueriesPerJob: row.maxQueriesPerJob,
    maxPagesPerJob: row.maxPagesPerJob,
    maxMinutesPerJob: row.maxMinutesPerJob,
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
