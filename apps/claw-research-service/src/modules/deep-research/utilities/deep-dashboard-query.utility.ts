import { type Prisma, ResearchJobBilling, ResearchJobStatus } from '../../../generated/prisma';
import {
  DEEP_ADMIN_LIST_DEFAULT_WINDOW_DAYS,
  DEEP_DASHBOARD_MS_PER_DAY,
} from '../constants/deep-dashboard.constants';
import { DEEP_BASE_PRICE_POLICY } from '../constants/deep-price-policy.constants';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import type { DeepAdminJobsQueryDto } from '../dto/deep-dashboard.dto';

/**
 * The columns an administrator may read of another user's job. `topic`, `questions`, `title`, `focus`,
 * `report`, `reportMarkdown`, `researchPlan` and the sources are NOT here, and so cannot reach the reply.
 */
export const adminJobSelect = {
  id: true,
  userId: true,
  status: true,
  stopReason: true,
  planSlug: true,
  origin: true,
  size: true,
  billing: true,
  language: true,
  stage: true,
  pagesAttempted: true,
  pagesRead: true,
  sourcesFound: true,
  searchCalls: true,
  queriesUsed: true,
  activeMs: true,
  costMicroUsd: true,
  vendorCostMicroUsd: true,
  priceMicroUsd: true,
  deletedAt: true,
  removal: true,
  createdAt: true,
  finishedAt: true,
} satisfies Prisma.ResearchJobSelect;

/**
 * Filters of the all-users table. The search is an exact job id or user id (the question text is not searchable
 * here, so the table cannot be used to probe it). Without a search or a `from`, the list looks back a fixed
 * number of days, so the `createdAt` index always bounds the scan.
 */
export function adminJobWhere(
  query: DeepAdminJobsQueryDto,
  now: Date,
): Prisma.ResearchJobWhereInput {
  const defaultFrom = new Date(
    now.getTime() - DEEP_ADMIN_LIST_DEFAULT_WINDOW_DAYS * DEEP_DASHBOARD_MS_PER_DAY,
  );
  const from = query.from ?? (query.q === undefined ? defaultFrom : undefined);
  const created: Prisma.DateTimeFilter = {
    ...(from === undefined ? {} : { gte: from }),
    ...(query.to === undefined ? {} : { lte: query.to }),
  };
  return {
    ...(Object.keys(created).length === 0 ? {} : { createdAt: created }),
    ...(query.status === undefined ? {} : { status: query.status }),
    ...(query.plan === undefined ? {} : { planSlug: query.plan }),
    ...(query.q === undefined ? {} : { OR: [{ id: query.q }, { userId: query.q }] }),
  };
}

/** Ended jobs that delivered nothing on the platform's side: failed, no report, or no search answered. */
function undeliveredJobs(): Prisma.ResearchJobWhereInput[] {
  return [
    { status: ResearchJobStatus.FAILED },
    {
      status: { in: [ResearchJobStatus.COMPLETED, ResearchJobStatus.COMPLETED_PARTIAL] },
      OR: [
        { reportMarkdown: null },
        { reportMarkdown: '' },
        // every search it sent failed: no research happened, so the count and the dollar went back
        { searchesAnswered: 0, failedQueries: { gt: 0 } },
      ],
    },
  ];
}

/** Jobs ended since `since` that gave their owner the count and the price back because of us. A cancel is not one. */
export function platformFaultRefundWhere(since: Date): Prisma.ResearchJobWhereInput {
  return {
    finishedAt: { gte: since },
    requestKey: { not: null },
    billing: { not: ResearchJobBilling.EXEMPT },
    OR: undeliveredJobs(),
  };
}

/**
 * Jobs whose count (and price) went back to their owner: the rule of `settleDecisionOf` (no report delivered, a failed
 * job, a cancel before an answered search; under a newer price rule, a stop that was not the owner's), for jobs that ever held something (not EXEMPT, with a key). The
 * report text is only filtered on, never selected.
 */
export function refundedJobWhere(from: Date): Prisma.ResearchJobWhereInput {
  return {
    createdAt: { gte: from },
    requestKey: { not: null },
    billing: { not: ResearchJobBilling.EXEMPT },
    OR: [
      ...undeliveredJobs(),
      {
        status: ResearchJobStatus.CANCELLED,
        AND: [
          { OR: [{ pricePolicyVersion: null }, { pricePolicyVersion: DEEP_BASE_PRICE_POLICY }] },
          { OR: [{ queriesUsed: 0 }, { AND: [{ searchCalls: 0 }, { sourcesFound: 0 }] }] },
        ],
      },
      {
        status: ResearchJobStatus.CANCELLED,
        pricePolicyVersion: { gt: DEEP_BASE_PRICE_POLICY },
        OR: [{ stopReason: null }, { stopReason: { not: DeepJobStopReason.CANCELLED_BY_USER } }],
      },
    ],
  };
}
