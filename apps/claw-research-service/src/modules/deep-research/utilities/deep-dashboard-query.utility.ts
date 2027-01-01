import { and, or } from '@prisma/orm-postgres/orm-client';

import { ResearchJobBilling, ResearchJobStatus } from '../../../generated/prisma';
import {
  DEEP_ADMIN_LIST_DEFAULT_WINDOW_DAYS,
  DEEP_DASHBOARD_MS_PER_DAY,
} from '../constants/deep-dashboard.constants';
import { DEEP_BASE_PRICE_POLICY } from '../constants/deep-price-policy.constants';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import type { DeepAdminJobsQueryDto } from '../dto/deep-dashboard.dto';
import type {
  DbCondition,
  ResearchJobCondition,
  ResearchJobFields,
} from '../types/deep-job-condition.types';

/**
 * The columns an administrator may read of another user's job. `topic`, `questions`, `title`, `focus`,
 * `report`, `reportMarkdown`, `researchPlan` and the sources are NOT here, and so cannot reach the reply.
 */
export const adminJobSelect = [
  'id',
  'userId',
  'status',
  'stopReason',
  'planSlug',
  'origin',
  'size',
  'billing',
  'language',
  'stage',
  'pagesAttempted',
  'pagesRead',
  'sourcesFound',
  'searchCalls',
  'queriesUsed',
  'activeMs',
  'costMicroUsd',
  'vendorCostMicroUsd',
  'priceMicroUsd',
  'deletedAt',
  'removal',
  'createdAt',
  'finishedAt',
] as const;

/**
 * Filters of the all-users table. The search is an exact job id or user id (the question text is not searchable
 * here, so the table cannot be used to probe it). Without a search or a `from`, the list looks back a fixed
 * number of days, so the `createdAt` index always bounds the scan.
 */
export function adminJobWhere(query: DeepAdminJobsQueryDto, now: Date): ResearchJobCondition {
  const defaultFrom = new Date(
    now.getTime() - DEEP_ADMIN_LIST_DEFAULT_WINDOW_DAYS * DEEP_DASHBOARD_MS_PER_DAY,
  );
  const from = query.from ?? (query.q === undefined ? defaultFrom : undefined);
  const { to, status, plan, q } = query;
  // Without a search there is always a `from`, so the list of conditions is never empty.
  return (job) => {
    const conditions: DbCondition[] = [
      ...(from === undefined ? [] : [job.createdAt.gte(from)]),
      ...(to === undefined ? [] : [job.createdAt.lte(to)]),
      ...(status === undefined ? [] : [job.status.eq(status)]),
      ...(plan === undefined ? [] : [job.planSlug.eq(plan)]),
      ...(q === undefined ? [] : [or(job.id.eq(q), job.userId.eq(q))]),
    ];
    return conditions.reduce((left: DbCondition, right: DbCondition): DbCondition =>
      and(left, right),
    );
  };
}

/** Ended jobs that delivered nothing on the platform's side: failed, no report, or no search answered. */
function undeliveredJobs(job: ResearchJobFields): readonly [DbCondition, DbCondition] {
  return [
    job.status.eq(ResearchJobStatus.FAILED),
    and(
      job.status.in([ResearchJobStatus.COMPLETED, ResearchJobStatus.COMPLETED_PARTIAL]),
      or(
        job.reportMarkdown.isNull(),
        job.reportMarkdown.eq(''),
        // every search it sent failed: no research happened, so the count and the dollar went back
        and(job.searchesAnswered.eq(0), job.failedQueries.gt(0)),
      ),
    ),
  ] as const;
}

/** Jobs ended since `since` that gave their owner the count and the price back because of us. A cancel is not one. */
export function platformFaultRefundWhere(since: Date): ResearchJobCondition {
  return (job) =>
    and(
      job.finishedAt.gte(since),
      job.requestKey.isNotNull(),
      job.billing.neq(ResearchJobBilling.EXEMPT),
      or(...undeliveredJobs(job)),
    );
}

/**
 * Jobs whose count (and price) went back to their owner: the rule of `settleDecisionOf` (no report delivered, a failed
 * job, a cancel before an answered search; under a newer price rule, a stop that was not the owner's), for jobs that ever held something (not EXEMPT, with a key). The
 * report text is only filtered on, never selected.
 */
export function refundedJobWhere(from: Date): ResearchJobCondition {
  return (job) =>
    and(
      job.createdAt.gte(from),
      job.requestKey.isNotNull(),
      job.billing.neq(ResearchJobBilling.EXEMPT),
      or(
        ...undeliveredJobs(job),
        and(
          job.status.eq(ResearchJobStatus.CANCELLED),
          or(job.pricePolicyVersion.isNull(), job.pricePolicyVersion.eq(DEEP_BASE_PRICE_POLICY)),
          or(job.queriesUsed.eq(0), and(job.searchCalls.eq(0), job.sourcesFound.eq(0))),
        ),
        and(
          job.status.eq(ResearchJobStatus.CANCELLED),
          job.pricePolicyVersion.gt(DEEP_BASE_PRICE_POLICY),
          or(job.stopReason.isNull(), job.stopReason.neq(DeepJobStopReason.CANCELLED_BY_USER)),
        ),
      ),
    );
}
