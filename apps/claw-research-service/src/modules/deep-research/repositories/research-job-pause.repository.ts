import { Injectable } from '@nestjs/common';
import { DeepResearchBudgetChoice, DeepResearchPauseReason } from '@claw/shared-types';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { Prisma, type ResearchJob, ResearchJobStatus } from '../../../generated/prisma';
import { runLedgerKey } from '../../governance/utilities/spend-cost.utility';
import { knownPricePolicy } from '../utilities/deep-price-policy.utility';
import { DB_NOW_SQL, PAUSE_OVER_SQL } from '../constants/deep-job-pause.constants';
import { jobStatusSql } from '../utilities/deep-job-pause-sql.utility';
import type {
  DeepJobNewBudget,
  DeepJobPauseRef,
  DeepJobPauseTake,
  DeepJobStopAtLimit,
  DeepJobTopUp,
} from '../types/deep-job-pause.types';

/**
 * The pause of a job at its accepted limit. Every change is ONE conditional update on (status, pauseId,
 * pauseRevision) that raises the revision, so of an approval, a finish, a cancel and the deadline exactly one wins.
 */
@Injectable()
export class ResearchJobPauseRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The worker lets go of a job that used its limit. False when the lease is lost, or a cancel or a finish waits. */
  async stopAtLimit(input: DeepJobStopAtLimit): Promise<boolean> {
    const { topUp } = input;
    const count = await this.prisma.$executeRaw`
      UPDATE "research_jobs" SET
        "status" = ${jobStatusSql(topUp === null ? ResearchJobStatus.PAUSED_BUDGET : ResearchJobStatus.EXTENDING)},
        "pauseId" = ${input.pauseId}, "pauseRevision" = "pauseRevision" + 1,
        "pauseReason" = ${DeepResearchPauseReason.BUDGET_REACHED}, "pausedAt" = ${DB_NOW_SQL},
        "decisionDeadlineAt" = ${DB_NOW_SQL} + make_interval(hours => ${input.decisionHours}::int),
        "topUpKey" = ${topUp?.key ?? null}, "topUpMicroUsd" = ${this.amountOf(topUp)},
        "budgetChoice" = CASE WHEN ${topUp !== null} THEN ${DeepResearchBudgetChoice.ASK}::"ResearchBudgetChoice"
          ELSE "budgetChoice" END,
        "leaseToken" = NULL, "leaseUntil" = NULL, "nextRunAt" = ${DB_NOW_SQL}, "updatedAt" = ${DB_NOW_SQL}
      WHERE "id" = ${input.jobId} AND "leaseToken" = ${input.leaseToken}
        AND "status" = ${jobStatusSql(ResearchJobStatus.RUNNING)} AND NOT "cancelRequested" AND "finishReason" IS NULL`;
    return count === 1;
  }

  /** The owner adds money, in time. The amount is written down before auth-service is asked. */
  approve(ref: DeepJobPauseRef, topUp: DeepJobTopUp): Promise<boolean> {
    return this.move(
      this.prisma,
      ref,
      [ResearchJobStatus.PAUSED_BUDGET],
      Prisma.sql`"status" = ${jobStatusSql(ResearchJobStatus.EXTENDING)}, "topUpKey" = ${topUp.key},
        "topUpMicroUsd" = ${this.amountOf(topUp)}, "nextRunAt" = ${DB_NOW_SQL}`,
      Prisma.sql`"decisionDeadlineAt" > ${DB_NOW_SQL} AND NOT "cancelRequested"`,
    );
  }

  /** The money is in: the job takes its old place in the line (`createdAt` never changes) under its new limit. */
  async resume(ref: DeepJobPauseRef, budget: DeepJobNewBudget): Promise<boolean> {
    const maxCost = BigInt(budget.maxCostMicroUsd);
    return this.prisma.$transaction(async (tx) => {
      const [before] = await tx.$queryRaw<Array<{ maxCost: bigint | null; runId: string }>>`
        SELECT "maxCostMicroUsd" AS "maxCost", "runId" FROM "research_jobs"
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
          "maxCostMicroUsd" = ${maxCost}, "reservedMicroUsd" = "reservedMicroUsd" + ${added},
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
   * worker ends the job the same way. A cancel may also take a job whose top-up is still being asked.
   */
  take(ref: DeepJobPauseRef, take: DeepJobPauseTake): Promise<boolean> {
    const cancels = take.finishReason === null;
    return this.move(
      this.prisma,
      ref,
      cancels
        ? [ResearchJobStatus.PAUSED_BUDGET, ResearchJobStatus.EXTENDING]
        : [ResearchJobStatus.PAUSED_BUDGET],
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
      WHERE ("status" = ${jobStatusSql(ResearchJobStatus.PAUSED_BUDGET)} AND ("decisionDeadlineAt" <= ${DB_NOW_SQL} OR "cancelRequested"))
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
