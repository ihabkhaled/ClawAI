import { Injectable } from '@nestjs/common';
import { and } from '@prisma/orm-postgres/orm-client';
import { DeepResearchBudgetChoice, DeepResearchPauseReason } from '@claw/shared-types';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type ResearchJob, ResearchJobStatus } from '../../../generated/prisma';
import type { PrismaSession } from '../../../generated/prisma/client';
import { withoutNul, withoutNulDeep } from '../../../common/utilities/without-nul.utility';
import { runLedgerKey } from '../../governance/utilities/spend-cost.utility';
import { DeepJobApprovalResult } from '../enums/deep-job-approval-result.enum';
import { addedCostOf, raisedReserveOf } from '../utilities/deep-job-pause.utility';
import { DEEP_JOB_TX_OPTIONS, RUNNABLE_JOB_STATUSES } from '../utilities/deep-job-queries.utility';
import { lockPlatformMoney, platformCommittedOf } from '../utilities/deep-platform-money.utility';
import { knownPricePolicy } from '../utilities/deep-price-policy.utility';
import { DB_NOW_SQL, PAUSE_OVER_SQL } from '../constants/deep-job-pause.constants';
import { jobStatusSql } from '../utilities/deep-job-pause-sql.utility';
import {
  int8Param,
  type SqlFragment,
  sqlFragment,
  sqlJoin,
  textParam,
  timeParam,
} from '../utilities/deep-sql.utility';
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
    return this.prisma.transaction(async (tx) => {
      const fits = await this.platformHasRoom(tx, input.jobId, topUp.addMicroUsd, platform);
      return this.stop(tx, fits ? input : { ...input, topUp: null });
    }, DEEP_JOB_TX_OPTIONS);
  }

  private async stop(db: PrismaSession, input: DeepJobStopAtLimit): Promise<boolean> {
    const { topUp } = input;
    const { affectedRows } = await db.execute(
      db.raw.sql`
      UPDATE "research_jobs" SET
        "status" = ${jobStatusSql(topUp === null ? ResearchJobStatus.PAUSED_BUDGET : ResearchJobStatus.EXTENDING)},
        "pauseId" = ${input.pauseId}, "pauseRevision" = "pauseRevision" + 1,
        "pauseReason" = ${DeepResearchPauseReason.BUDGET_REACHED}, "pausedAt" = ${DB_NOW_SQL},
        "decisionDeadlineAt" = ${DB_NOW_SQL} + make_interval(hours => ${input.decisionHours}::int),
        "topUpKey" = ${textParam(topUp?.key ?? null)}, "topUpMicroUsd" = ${this.amountOf(topUp)},
        "budgetChoice" = CASE WHEN ${topUp !== null} THEN ${DeepResearchBudgetChoice.ASK}::"ResearchBudgetChoice"
          ELSE "budgetChoice" END,
        "ownerPauseRequested" = FALSE,
        "leaseToken" = NULL, "leaseUntil" = NULL, "nextRunAt" = ${DB_NOW_SQL}, "updatedAt" = ${DB_NOW_SQL}
      WHERE "id" = ${input.jobId} AND "leaseToken" = ${input.leaseToken}
        AND "status" = ${jobStatusSql(ResearchJobStatus.RUNNING)} AND NOT "cancelRequested" AND "finishReason" IS NULL`
        .affectedCount()
        .build(),
    );
    return affectedRows === 1;
  }

  /** Writes the owner's wish down on a job that still searches. False when it may no longer be paused. */
  async requestOwnerPause(id: string, userId: string, maxPauses: number): Promise<boolean> {
    const asked = await this.prisma.orm.public.ResearchJob.where({
      id,
      userId,
      cancelRequested: false,
      finishReason: null,
    })
      .where((job) =>
        and(
          job.status.in(RUNNABLE_JOB_STATUSES),
          job.ownerPauses.lt(maxPauses),
          knownPricePolicy()(job),
        ),
      )
      .updateAndCount({ ownerPauseRequested: true });
    return asked === 1;
  }

  /**
   * Whoever holds the job lets go of it for its owner. False when the lease is lost, no pause is asked for, or a
   * cancel or a finish came in between.
   */
  async stopForOwner(input: DeepJobOwnerStop): Promise<boolean> {
    const { affectedRows } = await this.prisma.execute(
      this.prisma.raw.sql`
      UPDATE "research_jobs" SET
        "status" = ${jobStatusSql(ResearchJobStatus.PAUSED_OWNER)},
        "pauseId" = ${input.pauseId}, "pauseRevision" = "pauseRevision" + 1,
        "pauseReason" = ${DeepResearchPauseReason.OWNER}, "pausedAt" = ${DB_NOW_SQL},
        "decisionDeadlineAt" = ${DB_NOW_SQL} + make_interval(hours => ${input.maxHours}::int),
        "ownerPauseRequested" = FALSE, "ownerPauses" = "ownerPauses" + 1,
        "leaseToken" = NULL, "leaseUntil" = NULL, "nextRunAt" = ${DB_NOW_SQL}, "updatedAt" = ${DB_NOW_SQL}
      WHERE "id" = ${input.jobId} AND "leaseToken" = ${input.leaseToken} AND "ownerPauseRequested"
        AND "status" = ${jobStatusSql(ResearchJobStatus.RUNNING)} AND NOT "cancelRequested" AND "finishReason" IS NULL`
        .affectedCount()
        .build(),
    );
    return affectedRows === 1;
  }

  /**
   * The owner goes on, in time: the job takes its old place in the line. No money moves. With a redirect the same
   * update stores the new focus and drops the old plan, so the job never runs with one and not the other.
   */
  resumeOwner(ref: DeepJobPauseRef, redirect: DeepJobRedirect | null = null): Promise<boolean> {
    const queued = sqlFragment`"status" = ${jobStatusSql(ResearchJobStatus.QUEUED)}, "nextRunAt" = ${DB_NOW_SQL}, ${PAUSE_OVER_SQL}`;
    const change =
      redirect === null
        ? queued
        : sqlFragment`"focus" = ${withoutNul(redirect.focus)}, "researchPlan" = NULL,
          "planState" = ${JSON.stringify(withoutNulDeep(redirect.planState))}::jsonb, ${queued}`;
    return this.move(
      this.prisma,
      ref,
      [ResearchJobStatus.PAUSED_OWNER],
      change,
      sqlFragment`"decisionDeadlineAt" > ${DB_NOW_SQL} AND NOT "cancelRequested"`,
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
    return this.prisma.transaction(async (tx) => {
      if (!(await this.platformHasRoom(tx, ref.jobId, topUp.addMicroUsd, platform))) {
        return DeepJobApprovalResult.NO_ROOM;
      }
      const moved = await this.move(
        tx,
        ref,
        [ResearchJobStatus.PAUSED_BUDGET],
        sqlFragment`"status" = ${jobStatusSql(ResearchJobStatus.EXTENDING)}, "topUpKey" = ${topUp.key},
          "topUpMicroUsd" = ${this.amountOf(topUp)}, "nextRunAt" = ${DB_NOW_SQL}`,
        sqlFragment`"decisionDeadlineAt" > ${DB_NOW_SQL} AND NOT "cancelRequested"`,
      );
      return moved ? DeepJobApprovalResult.ACCEPTED : DeepJobApprovalResult.DECIDED;
    }, DEEP_JOB_TX_OPTIONS);
  }

  /** The platform's own monthly limit comes first: no owner's money lifts it. Holds the lock until the caller ends. */
  private async platformHasRoom(
    tx: PrismaSession,
    jobId: string,
    addMicroUsd: number,
    { limitMicroUsd, monthStart }: DeepPlatformLimit,
  ): Promise<boolean> {
    if (limitMicroUsd === null) {
      return true;
    }
    await lockPlatformMoney(tx);
    const job = await tx.orm.public.ResearchJob.where({ id: jobId }).first();
    if (job === null) {
      return false;
    }
    const committed = await platformCommittedOf(tx, monthStart);
    return committed + addedCostOf(job, addMicroUsd) <= limitMicroUsd;
  }

  /** The money is in: the job takes its old place in the line (`createdAt` never changes) under its new limit. */
  async resume(ref: DeepJobPauseRef, budget: DeepJobNewBudget): Promise<boolean> {
    const maxCost = BigInt(budget.maxCostMicroUsd);
    return this.prisma.transaction(async (tx) => {
      const [before]: DeepJobBudgetBefore[] = await tx.query(
        tx.raw.sql`
          SELECT "maxCostMicroUsd" AS "maxCost", "finalizationReserveMicroUsd" AS "reserve", "optionCaps", "runId"
          FROM "research_jobs"
          WHERE "id" = ${ref.jobId} FOR UPDATE`
          .returnsRow({
            maxCost: { codecId: 'pg/int8@1', nullable: true },
            reserve: 'pg/int8@1',
            optionCaps: { codecId: 'pg/jsonb@1', nullable: true },
            runId: 'pg/text@1',
          })
          .build(),
      );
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
        sqlFragment`"status" = ${jobStatusSql(ResearchJobStatus.QUEUED)}, "priceMicroUsd" = ${BigInt(budget.totalMicroUsd)},
          "maxCostMicroUsd" = ${maxCost}, "finalizationReserveMicroUsd" = ${raisedReserveOf(before, budget)},
          "reservedMicroUsd" = "reservedMicroUsd" + ${added},
          "optionCaps" = COALESCE(${textParam(caps)}::jsonb, "optionCaps"), "nextRunAt" = ${DB_NOW_SQL}, ${PAUSE_OVER_SQL}`,
      );
      if (moved && added > 0n) {
        await tx.orm.public.ResearchCostEntry.where({
          ledgerKey: runLedgerKey(before.runId),
        }).updateAndCount((entry, { fns }) => ({
          heldMicroUsd: fns.add(entry.heldMicroUsd, added),
        }));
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
      sqlFragment`"status" = ${jobStatusSql(ResearchJobStatus.PAUSED_BUDGET)}, "pauseId" = ${pauseId}, "topUpKey" = NULL,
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
      sqlFragment`"status" = ${jobStatusSql(ResearchJobStatus.RUNNING)}, "leaseToken" = ${take.leaseToken},
        "leaseUntil" = ${timeParam(take.leaseUntil)}, "cancelRequested" = "cancelRequested" OR ${cancels},
        "finishReason" = ${textParam(take.finishReason)}, ${PAUSE_OVER_SQL}`,
      // A cancel already asked for wins over a finish and over the deadline: the sweep carries it out.
      sqlFragment`(${cancels} OR NOT "cancelRequested")
        AND (${!take.overdueOnly} OR "decisionDeadlineAt" <= ${DB_NOW_SQL})`,
    );
  }

  /** Nobody answered in time, or a cancel was written down while the job was being paused. Oldest first. */
  async listToEnd(take: number): Promise<ResearchJob[]> {
    const rows = await this.prisma.query(
      this.prisma.raw.sql`
      SELECT "id" FROM "research_jobs"
      WHERE ("status" IN (${jobStatusSql(ResearchJobStatus.PAUSED_BUDGET)}, ${jobStatusSql(ResearchJobStatus.PAUSED_OWNER)}) AND ("decisionDeadlineAt" <= ${DB_NOW_SQL} OR "cancelRequested"))
        OR ("status" = ${jobStatusSql(ResearchJobStatus.EXTENDING)} AND "cancelRequested")
      ORDER BY "decisionDeadlineAt" LIMIT ${take}`
        .returnsRow({ id: 'pg/text@1' })
        .build(),
    );
    return this.prisma.orm.public.ResearchJob.where((job) =>
      and(job.id.in(rows.map((row) => row.id)), knownPricePolicy()(job)),
    )
      .orderBy((job) => job.decisionDeadlineAt.asc())
      .all();
  }

  /** Top-ups without an answer yet, the ones asked longest ago first. */
  async listExtending(take: number): Promise<ResearchJob[]> {
    return this.prisma.orm.public.ResearchJob.where({
      status: ResearchJobStatus.EXTENDING,
      cancelRequested: false,
    })
      .where(knownPricePolicy())
      .orderBy((job) => job.nextRunAt.asc())
      .limit(take)
      .all();
  }

  /** Asked without an answer: it moves behind the others. The pause itself does not change. */
  async noteAsked(ref: DeepJobPauseRef): Promise<void> {
    await this.prisma.execute(
      this.prisma.raw.sql`
      UPDATE "research_jobs" SET "nextRunAt" = ${DB_NOW_SQL}
      WHERE "id" = ${ref.jobId} AND "status" = ${jobStatusSql(ResearchJobStatus.EXTENDING)}
        AND "pauseId" = ${ref.pauseId} AND "pauseRevision" = ${ref.revision}`
        .affectedCount()
        .build(),
    );
  }

  private amountOf(topUp: DeepJobTopUp | null): SqlFragment {
    return sqlFragment`${int8Param(topUp === null ? null : BigInt(topUp.addMicroUsd))}::bigint`;
  }

  private async move(
    db: PrismaSession,
    ref: DeepJobPauseRef,
    from: ResearchJobStatus[],
    set: SqlFragment,
    only: SqlFragment = sqlFragment`TRUE`,
  ): Promise<boolean> {
    const states = sqlJoin(from.map(jobStatusSql), sqlFragment`, `);
    const { affectedRows } = await db.execute(
      db.raw.sql`
        UPDATE "research_jobs" SET ${set}, "pauseRevision" = "pauseRevision" + 1, "updatedAt" = ${DB_NOW_SQL}
        WHERE "id" = ${ref.jobId} AND "status" IN (${states})
          AND "pauseId" = ${ref.pauseId} AND "pauseRevision" = ${ref.revision} AND (${only})`
        .affectedCount()
        .build(),
    );
    return affectedRows === 1;
  }
}
