import { type Prisma, ResearchJobStatus } from '../../../generated/prisma';
import { DEEP_JOB_LOCK_KEY } from '../constants/deep-research.constants';
import { addedCostOf } from './deep-job-pause.utility';
import { ACTIVE_JOB_STATUSES } from './deep-job-queries.utility';

/** Starts, claims and top-ups are decided one after another under this lock, so no two fit into the same last room. */
export async function lockPlatformMoney(tx: Prisma.TransactionClient): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${DEEP_JOB_LOCK_KEY}, 0))`;
}

/**
 * What the platform has promised this month: finished jobs at what they cost, active ones at what they may still cost,
 * a top-up that is being asked for included.
 */
export async function platformCommittedOf(
  tx: Prisma.TransactionClient,
  monthStart: Date,
): Promise<number> {
  const finished = await tx.researchJob.aggregate({
    where: { createdAt: { gte: monthStart }, status: { notIn: ACTIVE_JOB_STATUSES } },
    _sum: { costMicroUsd: true },
  });
  const active = await tx.researchJob.findMany({
    where: { status: { in: ACTIVE_JOB_STATUSES } },
    select: {
      status: true,
      costMicroUsd: true,
      reservedMicroUsd: true,
      priceMicroUsd: true,
      maxCostMicroUsd: true,
      topUpMicroUsd: true,
    },
  });
  return active.reduce(
    (total, job) => {
      const own = job.costMicroUsd > job.reservedMicroUsd ? job.costMicroUsd : job.reservedMicroUsd;
      const asked =
        job.status === ResearchJobStatus.EXTENDING && job.topUpMicroUsd !== null
          ? addedCostOf(job, Number(job.topUpMicroUsd))
          : 0;
      return total + Number(own) + asked;
    },
    Number(finished._sum.costMicroUsd ?? 0),
  );
}
