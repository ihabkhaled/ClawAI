import { and } from '@prisma/orm-postgres/orm-client';
import { ResearchJobStatus } from '../../../generated/prisma';
import type { PrismaSession } from '../../../generated/prisma/client';
import { DEEP_JOB_LOCK_KEY } from '../constants/deep-research.constants';
import { addedCostOf } from './deep-job-pause.utility';
import { ACTIVE_JOB_STATUSES } from './deep-job-queries.utility';

/** Starts, claims and top-ups are decided one after another under this lock, so no two fit into the same last room. */
export async function lockPlatformMoney(tx: PrismaSession): Promise<void> {
  await tx.execute(
    tx.raw.sql`SELECT pg_advisory_xact_lock(hashtextextended(${DEEP_JOB_LOCK_KEY}, 0))`
      .affectedCount()
      .build(),
  );
}

/**
 * What the platform has promised this month: finished jobs at what they cost, active ones at what they may still cost,
 * a top-up that is being asked for included.
 */
export async function platformCommittedOf(tx: PrismaSession, monthStart: Date): Promise<number> {
  const finished = await tx.orm.public.ResearchJob.where((job) =>
    and(job.createdAt.gte(monthStart), job.status.notIn(ACTIVE_JOB_STATUSES)),
  ).aggregate((agg) => ({ sumCostMicroUsd: agg.sum('costMicroUsd') }));
  const active = await tx.orm.public.ResearchJob.where((job) => job.status.in(ACTIVE_JOB_STATUSES))
    .select(
      'status',
      'costMicroUsd',
      'reservedMicroUsd',
      'priceMicroUsd',
      'maxCostMicroUsd',
      'topUpMicroUsd',
    )
    .all();
  return active.reduce(
    (total, job) => {
      const own = job.costMicroUsd > job.reservedMicroUsd ? job.costMicroUsd : job.reservedMicroUsd;
      const asked =
        job.status === ResearchJobStatus.EXTENDING && job.topUpMicroUsd !== null
          ? addedCostOf(job, Number(job.topUpMicroUsd))
          : 0;
      return total + Number(own) + asked;
    },
    Number(finished.sumCostMicroUsd ?? 0),
  );
}
