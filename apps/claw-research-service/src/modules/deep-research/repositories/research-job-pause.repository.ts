import { Injectable } from '@nestjs/common';
import { DeepResearchBudgetChoice, DeepResearchPauseReason } from '@claw/shared-types';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { Prisma, type ResearchJob, ResearchJobStatus } from '../../../generated/prisma';
import { withoutNul, withoutNulDeep } from '../../../common/utilities/without-nul.utility';
import { runLedgerKey } from '../../governance/utilities/spend-cost.utility';
import { DeepJobApprovalResult } from '../enums/deep-job-approval-result.enum';
import { addedCostOf, raisedReserveOf } from '../utilities/deep-job-pause.utility';
import { DEEP_JOB_TX_OPTIONS, RUNNABLE_JOB_STATUSES } from '../utilities/deep-job-queries.utility';
import { lockPlatformMoney, platformCommittedOf } from '../utilities/deep-platform-money.utility';
import { knownPricePolicy } from '../utilities/deep-price-policy.utility';
import { DB_NOW_SQL, PAUSE_OVER_SQL } from '../constants/deep-job-pause.constants';
import { jobStatusSql } from '../utilities/deep-job-pause-sql.utility';
import type {
  DeepJobBudgetBefore,
  DeepJobNewBudget,
  DeepJobPauseRef,
  DeepJobPauseTake,
  DeepJobStopAtLimit,
  DeepJobTopUp,
  DeepPlatformLimit,
} from '../types/deep-job-pause.types';
import type { DeepJobOwnerStop, DeepJobRedirect } from '../types/deep-owner-pause.types';

/**
 * The pause of a job at its accepted limit. Every change is ONE conditional update on (status, pauseId,
 * pauseRevision) that raises the revision, so of an approval, a finish, a cancel and the deadline exactly one wins.
 */
@Injectable()
export class ResearchJobPauseRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The worker lets go of a job that used its limit. False when the lease is lost, or a cancel or a finish waits. A
   * second limit the platform has no room for is not asked for: the job waits for its owner instead.
   */
  async stopAtLimit(input: DeepJobStopAtLimit, platform: DeepPlatformLimit): Promise<boolean> {
    const { topUp } = input;
    if (topUp === null) {
      return this.stop(this.prisma, input);
    }
    return this.prisma.$transaction(async (tx) => {
      const fits = await this.platformHasRoom(tx, input.jobId, topUp.addMicroUsd, platform);
      return this.stop(tx, fits ? input : { ...input, topUp: null });
    }, DEEP_JOB_TX_OPTIONS);
  }

  private async stop(
    db: Pick<Prisma.TransactionClient, '$executeRaw'>,
    input: DeepJobStopAtLimit,
  ): Promise<boolean> {
    const { topUp } = input;
    const count = await db.$executeRaw`
      UPDATE "research_jobs" SET
        "status" = ${jobStatusSql(topUp === null ? ResearchJobStatus.PAUSED_BUDGET : ResearchJobStatus.EXTENDING)},
        "pauseId" = ${input.pauseId}, "pauseRevision" = "pauseRevision" + 1,
        "pauseReason" = ${DeepResearchPauseReason.BUDGET_REACHED}, "pausedAt" = ${DB_NOW_SQL},
        "decisionDeadlineAt" = ${DB_NOW_SQL} + make_interval(hours => ${input.decisionHours}::int),
        "topUpKey" = ${topUp?.key ?? null}, "topUpMicroUsd" = ${this.amountOf(topUp)},
        "budgetChoice" = CASE WHEN ${topUp !== null} THEN ${DeepResearchBudgetChoice.ASK}::"ResearchBudgetChoice"
          ELSE "budgetChoice" END,
        "ownerPauseRequested" = FALSE,
        "leaseToken" = NULL, "leaseUntil" = NULL, "nextRunAt" = ${DB_NOW_SQL}, "updatedAt" = ${DB_NOW_SQL}
      WHERE "id" = ${input.jobId} AND "leaseToken" = ${input.leaseToken}
        AND "status" = ${jobStatusSql(ResearchJobStatus.RUNNING)} AND NOT "cancelRequested" AND "finishReason" IS NULL`;
    return count === 1;
  }

  /** Writes the owner's wish down on a job that still searches. False when it may no longer be paused. */
  async requestOwnerPause(id: string, userId: string, maxPauses: number): Promise<boolean> {
    const asked = await this.prisma.researchJob.updateMany({
      where: {
        id,
        userId,
        status: { in: RUNNABLE_JOB_STATUSES },
        cancelRequested: false,
        finishReason: null,
        ownerPauses: { lt: maxPauses },
        AND: [knownPricePolicy()],
      },
      data: { ownerPauseRequested: true },
    });
    return asked.count === 1;
  }

  /**
   * Whoever holds the job lets go of it for its owner. False when the lease is lost, no pause is asked for, or a
   * cancel or a finish came in between.
   */
  async stopForOwner(input: DeepJobOwnerStop): Promise<boolean> {
    const count = await this.prisma.$executeRaw`
      UPDATE "research_jobs" SET
        "status" = ${jobStatusSql(ResearchJobStatus.PAUSED_OWNER)},
        "pauseId" = ${input.pauseId}, "pauseRevision" = "pauseRevision" + 1,
        "pauseReason" = ${DeepResearchPauseReason.OWNER}, "pausedAt" = ${DB_NOW_SQL},
        "decisionDeadlineAt" = ${DB_NOW_SQL} + make_interval(hours => ${input.maxHours}::int),
        "ownerPauseRequested" = FALSE, "ownerPauses" = "ownerPauses" + 1,
        "leaseToken" = NULL, "leaseUntil" = NULL, "nextRunAt" = ${DB_NOW_SQL}, "updatedAt" = ${DB_NOW_SQL}
      WHERE "id" = ${input.jobId} AND "leaseToken" = ${input.leaseToken} AND "ownerPauseRequested"
        AND "status" = ${jobStatusSql(ResearchJobStatus.RUNNING)} AND NOT "cancelRequested" AND "finishReason" IS NULL`;
    return count === 1;
  }

  /**
   * The owner goes on, in time: the job takes its old place in the line. No money moves. With a redirect the same
   * update stores the new focus and drops the old plan, so the job never runs with one and not the other.
   */
  resumeOwner(ref: DeepJobPauseRef, redirect: DeepJobRedirect | null = null): Promise<boolean> {
    const aimed =
      redirect === null
        ? Prisma.empty
        : Prisma.sql`"focus" = ${withoutNul(redirect.focus)}, "researchPlan" = NULL,
          "planState" = ${JSON.stringify(withoutNulDeep(redirect.planState))}::jsonb, `;
    return this.move(
      this.prisma,
      ref,
      [ResearchJobStatus.PAUSED_OWNER],
      Prisma.sql`${aimed}"status" = ${jobStatusSql(ResearchJobStatus.QUEUED)}, "nextRunAt" = ${DB_NOW_SQL}, ${PAUSE_OVER_SQL}`,
      Prisma.sql`"decisionDeadlineAt" > ${DB_NOW_SQL} AND NOT "cancelRequested"`,
    );
  }

  /**
   * The owner adds money, in time. The amount is written down before auth-service is asked, and counts against the
   * platform's monthly limit from that moment.
   */
  approve(
    ref: DeepJobPauseRef,
    topUp: DeepJobTopUp,
    platform: DeepPlatformLimit,
  ): Promise<DeepJobApprovalResult> {
    return this.prisma.$transaction(async (tx) => {
      if (!(await this.platformHasRoom(tx, ref.jobId, topUp.addMicroUsd, platform))) {
        return DeepJobApprovalResult.NO_ROOM;
      }
      const moved = await this.move(
        tx,
        ref,
        [ResearchJobStatus.PAUSED_BUDGET],
        Prisma.sql`"status" = ${jobStatusSql(ResearchJobStatus.EXTENDING)}, "topUpKey" = ${topUp.key},
          "topUpMicroUsd" = ${this.amountOf(topUp)}, "nextRunAt" = ${DB_NOW_SQL}`,
        Prisma.sql`"decisionDeadlineAt" > ${DB_NOW_SQL} AND NOT "cancelRequested"`,
      );
      return moved ? DeepJobApprovalResult.ACCEPTED : DeepJobApprovalResult.DECIDED;
    }, DEEP_JOB_TX_OPTIONS);
  }

  /** The platform's own monthly limit comes first: no owner's money lifts it. Holds the lock until the caller ends. */
  private async platformHasRoom(
    tx: Prisma.TransactionClient,
    jobId: string,
    addMicroUsd: number,
    { limitMicroUsd, monthStart }: DeepPlatformLimit,
  ): Promise<boolean> {
    if (limitMicroUsd === null) {
      return true;
    }
    await lockPlatformMoney(tx);
    const job = await tx.researchJob.findUnique({ where: { id: jobId } });
    if (job === null) {
      return false;
    }
    const committed = await platformCommittedOf(tx, monthStart);
    return committed + addedCostOf(job, addMicroUsd) <= limitMicroUsd;
  }

  /** The money is in: the job takes its old place in the line (`createdAt` never changes) under its new limit. */
  async resume(ref: DeepJobPauseRef, budget: DeepJobNewBudget): Promise<boolean> {
    const maxCost = BigInt(budget.maxCostMicroUsd);
    return this.prisma.$transaction(async (tx) => {
      const [before] = await tx.$queryRaw<DeepJobBudgetBefore[]>`
        SELECT "maxCostMicroUsd" AS "maxCost", "finalizationReserveMicroUsd" AS "reserve", "optionCaps", "runId"
        FROM "research_jobs"
        WHERE "id" = ${ref.jobId} FOR UPDATE`;
      if (before === undefined) {
        return false;
      }
      const added =
        before.maxCost === null || maxCost <= before.maxCost ? 0n : maxCost - before.maxCost;
      const caps = budget.optionCaps === null ? null : JSON.stringify(budget.optionCaps);
      const moved = await this.move(
        tx,
        ref,
        [ResearchJobStatus.EXTENDING],
        Prisma.sql`"status" = ${jobStatusSql(ResearchJobStatus.QUEUED)}, "priceMicroUsd" = ${BigInt(budget.totalMicroUsd)},
          "maxCostMicroUsd" = ${maxCost}, "finalizationReserveMicroUsd" = ${raisedReserveOf(before, budget)},
          "reservedMicroUsd" = "reservedMicroUsd" + ${added},
          "optionCaps" = COALESCE(${caps}::jsonb, "optionCaps"), "nextRunAt" = ${DB_NOW_SQL}, ${PAUSE_OVER_SQL}`,
      );
      if (moved && added > 0n) {
        await tx.researchCostEntry.updateMany({
          where: { ledgerKey: runLedgerKey(before.runId) },
          data: { heldMicroUsd: { increment: added } },
        });
      }
      return moved;
    });
  }

  /** auth-service said no: the owner decides again until the SAME deadline, under a new pause id and approval key. */
  refuse(ref: DeepJobPauseRef, pauseId: string): Promise<boolean> {
    return this.move(
      this.prisma,
      ref,
      [ResearchJobStatus.EXTENDING],
      Prisma.sql`"status" = ${jobStatusSql(ResearchJobStatus.PAUSED_BUDGET)}, "pauseId" = ${pauseId}, "topUpKey" = NULL,
        "topUpMicroUsd" = NULL`,
    );
  }

  /**
   * One caller takes a paused job to end it. What it is ended with stays on the row, so when that caller dies the
   * worker ends the job the same way. A cancel, and the deadline, may also take a job whose top-up is still being
   * asked: auth-service gives back at the settlement what that top-up took and the job did not use.
   */
  take(ref: DeepJobPauseRef, take: DeepJobPauseTake): Promise<boolean> {
    const cancels = take.finishReason === null;
    return this.move(
      this.prisma,
      ref,
      cancels || take.overdueOnly
        ? [
            ResearchJobStatus.PAUSED_BUDGET,
            ResearchJobStatus.PAUSED_OWNER,
            ResearchJobStatus.EXTENDING,
          ]
        : [ResearchJobStatus.PAUSED_BUDGET, ResearchJobStatus.PAUSED_OWNER],
      Prisma.sql`"status" = ${jobStatusSql(ResearchJobStatus.RUNNING)}, "leaseToken" = ${take.leaseToken},
        "leaseUntil" = ${take.leaseUntil}, "cancelRequested" = "cancelRequested" OR ${cancels},
        "finishReason" = ${take.finishReason}, ${PAUSE_OVER_SQL}`,
      // A cancel already asked for wins over a finish and over the deadline: the sweep carries it out.
      Prisma.sql`(${cancels} OR NOT "cancelRequested")
        AND (${!take.overdueOnly} OR "decisionDeadlineAt" <= ${DB_NOW_SQL})`,
    );
  }

  /** Nobody answered in time, or a cancel was written down while the job was being paused. Oldest first. */
  async listToEnd(take: number): Promise<ResearchJob[]> {
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "research_jobs"
      WHERE ("status" IN (${jobStatusSql(ResearchJobStatus.PAUSED_BUDGET)}, ${jobStatusSql(ResearchJobStatus.PAUSED_OWNER)}) AND ("decisionDeadlineAt" <= ${DB_NOW_SQL} OR "cancelRequested"))
        OR ("status" = ${jobStatusSql(ResearchJobStatus.EXTENDING)} AND "cancelRequested")
      ORDER BY "decisionDeadlineAt" LIMIT ${take}`;
    return this.prisma.researchJob.findMany({
      where: { id: { in: rows.map((row) => row.id) }, AND: [knownPricePolicy()] },
      orderBy: { decisionDeadlineAt: 'asc' },
    });
  }

  /** Top-ups without an answer yet, the ones asked longest ago first. */
  listExtending(take: number): Promise<ResearchJob[]> {
    return this.prisma.researchJob.findMany({
      where: {
        status: ResearchJobStatus.EXTENDING,
        cancelRequested: false,
        AND: [knownPricePolicy()],
      },
      orderBy: { nextRunAt: 'asc' },
      take,
    });
  }

  /** Asked without an answer: it moves behind the others. The pause itself does not change. */
  async noteAsked(ref: DeepJobPauseRef): Promise<void> {
    await this.prisma.$executeRaw`
      UPDATE "research_jobs" SET "nextRunAt" = ${DB_NOW_SQL}
      WHERE "id" = ${ref.jobId} AND "status" = ${jobStatusSql(ResearchJobStatus.EXTENDING)}
        AND "pauseId" = ${ref.pauseId} AND "pauseRevision" = ${ref.revision}`;
  }

  private amountOf(topUp: DeepJobTopUp | null): Prisma.Sql {
    return Prisma.sql`${topUp === null ? null : BigInt(topUp.addMicroUsd)}::bigint`;
  }

  private async move(
    db: Pick<Prisma.TransactionClient, '$executeRaw'>,
    ref: DeepJobPauseRef,
    from: ResearchJobStatus[],
    set: Prisma.Sql,
    only: Prisma.Sql = Prisma.sql`TRUE`,
  ): Promise<boolean> {
    const count = await db.$executeRaw`
      UPDATE "research_jobs" SET ${set}, "pauseRevision" = "pauseRevision" + 1, "updatedAt" = ${DB_NOW_SQL}
      WHERE "id" = ${ref.jobId} AND "status" IN (${Prisma.join(from.map(jobStatusSql))})
        AND "pauseId" = ${ref.pauseId} AND "pauseRevision" = ${ref.revision} AND (${only})`;
    return count === 1;
  }
}
