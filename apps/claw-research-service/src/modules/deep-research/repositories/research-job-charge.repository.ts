import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { DeepResearchPriceLineKey } from '@claw/shared-types';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { ResearchChargeStatus, ResearchJobStatus } from '../../../generated/prisma';
import type { PrismaSession } from '../../../generated/prisma/client';
import { runLedgerKey } from '../../governance/utilities/spend-cost.utility';
import { DeepJobHoldResult } from '../enums/deep-job-hold-result.enum';
import { ACTIVE_JOB_STATUSES } from '../utilities/deep-job-queries.utility';
import { optionCapsOf } from '../utilities/deep-job-money.utility';
import { jobStatusSql } from '../utilities/deep-job-pause-sql.utility';
import { sqlFragment, sqlJoin } from '../utilities/deep-sql.utility';
import type { DeepJobOptionTotals } from '../types/deep-job-money.types';
import type { DeepChargeHoldInput, DeepHeldJobRow } from '../types/deep-ledger.types';

/**
 * The money ledger of one Deep research job: one row per paid call, `HELD -> SETTLED | RELEASED | UNKNOWN`.
 * `research_jobs.heldMicroUsd` is the sum still held (HELD and UNKNOWN). Every write takes the job row first, so
 * two workers can neither pass the cap together nor deadlock. No transaction stays open during a network call.
 */
@Injectable()
export class ResearchJobChargeRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * One statement decides room: what is spent, held and kept for the report, plus this call, stays at or under the
   * job's cap. The row of the call is written in the same transaction. A released call may be held again.
   */
  async hold(input: DeepChargeHoldInput): Promise<DeepJobHoldResult> {
    const { jobId, operationId, leaseToken } = input;
    const max = BigInt(input.maxMicroUsd);
    return this.prisma.transaction(async (tx) => {
      // The row comes back with the hold on it, so a job without options needs no further read.
      const [held]: DeepHeldJobRow[] = await tx.query(
        tx.raw.sql`
          UPDATE "research_jobs" SET "heldMicroUsd" = "heldMicroUsd" + ${max}
          WHERE "id" = ${jobId} AND "leaseToken" = ${leaseToken}
            AND "status" = ${jobStatusSql(ResearchJobStatus.RUNNING)}
            AND NOT "cancelRequested" AND "finishReason" IS NULL
            AND ("maxCostMicroUsd" IS NULL
              OR "costMicroUsd" + "heldMicroUsd" + "finalizationReserveMicroUsd" + ${max} <= "maxCostMicroUsd")
          RETURNING "optionCaps", "maxCostMicroUsd", "costMicroUsd", "heldMicroUsd",
            "finalizationReserveMicroUsd"`
          .returnsRow({
            optionCaps: { codecId: 'pg/jsonb@1', nullable: true },
            maxCostMicroUsd: { codecId: 'pg/int8@1', nullable: true },
            costMicroUsd: 'pg/int8@1',
            heldMicroUsd: 'pg/int8@1',
            finalizationReserveMicroUsd: 'pg/int8@1',
          })
          .build(),
      );
      if (held === undefined) {
        return DeepJobHoldResult.NO_ROOM;
      }
      const row = await tx.orm.public.ResearchJobCharge.where({ jobId, operationId }).first();
      if (row !== null && row.status !== ResearchChargeStatus.RELEASED) {
        await this.giveBack(tx, jobId, max);
        return DeepJobHoldResult.REPEAT;
      }
      if (!(await this.lineHasRoom(tx, held, jobId, input.lineKey, max))) {
        await this.giveBack(tx, jobId, max);
        return DeepJobHoldResult.NO_ROOM;
      }
      const call = {
        lineKey: input.lineKey,
        status: ResearchChargeStatus.HELD,
        maxMicroUsd: max,
        costMicroUsd: null,
        settledAt: null,
      };
      await tx.orm.public.ResearchJobCharge.upsert({
        create: { jobId, operationId, ...call },
        update: call,
        conflictOn: ['jobId', 'operationId'],
      });
      return DeepJobHoldResult.HELD;
    });
  }

  /**
   * A job started with options keeps their money apart: an option spends at most its own cap, and the job itself
   * never touches what the options were given. Runs under the job row lock; `job` already counts the hold of `max`.
   */
  private async lineHasRoom(
    tx: PrismaSession,
    job: DeepHeldJobRow,
    jobId: string,
    lineKey: string,
    max: bigint,
  ): Promise<boolean> {
    const caps = optionCapsOf(job.optionCaps);
    if (caps.size === 0) {
      // Without options there is one line; a call for an option nobody bought is never paid from the job's money.
      return lineKey === DeepResearchPriceLineKey.BASE;
    }
    if (job.maxCostMicroUsd === null) {
      return false;
    }
    const usage = await this.optionUsage(tx, jobId);
    if (lineKey !== DeepResearchPriceLineKey.BASE) {
      const cap = caps.get(lineKey);
      return cap !== undefined && (usage.get(lineKey) ?? 0n) + max <= cap;
    }
    const sum = (amounts: Iterable<bigint>): bigint =>
      [...amounts].reduce((total, amount) => total + amount, 0n);
    const baseCommitted = job.costMicroUsd + job.heldMicroUsd - sum(usage.values());
    return (
      baseCommitted + job.finalizationReserveMicroUsd <= job.maxCostMicroUsd - sum(caps.values())
    );
  }

  /** What each option of a job holds or has spent now. */
  optionUsageOf(jobId: string): Promise<Map<string, bigint>> {
    return this.optionUsage(this.prisma, jobId);
  }

  /** What each option holds or has spent: a call in flight or unknown at its hold, a booked one at most its hold. */
  private async optionUsage(tx: PrismaSession, jobId: string): Promise<Map<string, bigint>> {
    const settled = sqlFragment`${ResearchChargeStatus.SETTLED}::"ResearchChargeStatus"`;
    const released = sqlFragment`${ResearchChargeStatus.RELEASED}::"ResearchChargeStatus"`;
    const rows = await tx.query(
      tx.raw.sql`
        SELECT "lineKey" AS "key",
          COALESCE(SUM(CASE
            WHEN "status" = ${settled}
              THEN LEAST("costMicroUsd", "maxMicroUsd")
            WHEN "status" = ${released} THEN 0
            ELSE "maxMicroUsd" END), 0)::bigint AS "used"
        FROM "research_job_charges"
        WHERE "jobId" = ${jobId} AND "lineKey" <> ${DeepResearchPriceLineKey.BASE}
        GROUP BY "lineKey"`
        .returnsRow({ key: 'pg/text@1', used: 'pg/int8@1' })
        .build(),
    );
    return new Map(rows.map((row) => [row.key, row.used]));
  }

  /**
   * The call ran: its hold ends and its cost is the job's. Once. The owner never pays more than was held: the row keeps
   * the real cost, the job gets at most the hold (a job without a cap holds nothing and gets the real cost). A cost that
   * arrives after the job was settled, or after settlement closed the call, stays on its row only (the platform's):
   * `settledAt` says that the cost was put on the job, so every other reader counts exactly those rows.
   */
  async settle(jobId: string, operationId: string, costMicroUsd: number): Promise<boolean> {
    const cost = BigInt(costMicroUsd);
    return this.prisma.transaction(async (tx) => {
      const row = await this.lockOpen(tx, jobId, operationId);
      if (row === null) {
        return false;
      }
      await this.endHold(tx, jobId, row, cost);
      const paid = row.capped && cost > row.maxMicroUsd ? row.maxMicroUsd : cost;
      const booked = await tx.orm.public.ResearchJob.where({ id: jobId, settledAt: null })
        .with((query) =>
          row.status === ResearchChargeStatus.UNKNOWN
            ? query.where((job) => job.status.in(ACTIVE_JOB_STATUSES))
            : query,
        )
        .updateAndCount((job, { fns }) => ({
          costMicroUsd: fns.add(job.costMicroUsd, paid),
        }));
      const onTheJob = booked === 1;
      requireRow(
        await tx.orm.public.ResearchJobCharge.where({ id: row.id }).updateFirst({
          status: ResearchChargeStatus.SETTLED,
          costMicroUsd: cost,
          settledAt: onTheJob ? new Date() : null,
        }),
        'ResearchJobCharge',
      );
      if (onTheJob) {
        await this.addToMonthlySpend(tx, jobId, paid);
      }
      return true;
    });
  }

  /**
   * The month's spend row of a job is written when its search ends. A call booked after that, every call of the report
   * among them, is added here; before that nothing is, because the end writes the whole cost.
   */
  private async addToMonthlySpend(tx: PrismaSession, jobId: string, paid: bigint): Promise<void> {
    const { runId } = requireRow(
      await tx.orm.public.ResearchJob.where({ id: jobId }).select('runId').first(),
      'ResearchJob',
    );
    await tx.orm.public.ResearchCostEntry.where({ ledgerKey: runLedgerKey(runId) })
      .where((entry) => entry.completedAt.isNotNull())
      .updateAndCount((entry, { fns }) => ({
        costMicroUsd: fns.add(entry.costMicroUsd, paid),
      }));
  }

  /** The call was not sent, or the vendor turned it away unbilled: nothing is owed. */
  async release(jobId: string, operationId: string): Promise<boolean> {
    return this.prisma.transaction(async (tx) => {
      const row = await this.lockOpen(tx, jobId, operationId);
      if (row === null || row.status !== ResearchChargeStatus.HELD) {
        return false;
      }
      requireRow(
        await tx.orm.public.ResearchJobCharge.where({ id: row.id }).updateFirst({
          status: ResearchChargeStatus.RELEASED,
          settledAt: new Date(),
        }),
        'ResearchJobCharge',
      );
      await this.endHold(tx, jobId, row, 0n);
      return true;
    });
  }

  /**
   * Sent, and nobody knows whether it will be billed: the hold stays, the owner is not charged, and `costMicroUsd`
   * records what the platform may have to carry.
   */
  async unknown(jobId: string, operationId: string, costMicroUsd: number | null): Promise<boolean> {
    const moved = await this.prisma.orm.public.ResearchJobCharge.where({
      jobId,
      operationId,
      status: ResearchChargeStatus.HELD,
    }).updateAndCount({
      status: ResearchChargeStatus.UNKNOWN,
      costMicroUsd: costMicroUsd === null ? null : BigInt(costMicroUsd),
    });
    return moved === 1;
  }

  /**
   * Ends the booking of an ended job: a row still held was never booked and stays unpaid by the owner. The job row is
   * locked first, so a late booking is either wholly before this (and in the job's cost) or finds the call closed.
   */
  async closeOpen(jobId: string): Promise<number> {
    return this.prisma.transaction(async (tx) => {
      await tx.execute(
        tx.raw.sql`SELECT 1 FROM "research_jobs" WHERE "id" = ${jobId} FOR UPDATE`
          .affectedCount()
          .build(),
      );
      const moved = await tx.orm.public.ResearchJobCharge.where({
        jobId,
        status: ResearchChargeStatus.HELD,
      }).updateAndCount({ status: ResearchChargeStatus.UNKNOWN });
      return moved;
    });
  }

  /**
   * The calls of each option, added up. A call whose cost never reached the job is tried but not done: one rule for
   * both, so an option is never told less than the job was charged for it. The base part is not here: it is whatever of the job's cost no option used.
   */
  async optionTotals(jobId: string): Promise<DeepJobOptionTotals[]> {
    const options = Object.values(DeepResearchPriceLineKey).filter(
      (key) => key !== DeepResearchPriceLineKey.BASE,
    );
    const held = sqlFragment`${ResearchChargeStatus.HELD}::"ResearchChargeStatus"`;
    const settled = sqlFragment`${ResearchChargeStatus.SETTLED}::"ResearchChargeStatus"`;
    const keys = sqlJoin(
      options.map((key) => sqlFragment`${key}`),
      sqlFragment`, `,
    );
    const rows = await this.prisma.query(
      this.prisma.raw.sql`
        SELECT "lineKey" AS "key",
          COUNT(*) FILTER (WHERE "status" <> ${held}) AS "tried",
          COUNT(*) FILTER (WHERE "status" = ${settled}
            AND "settledAt" IS NOT NULL) AS "done",
          COALESCE(SUM(LEAST("costMicroUsd", "maxMicroUsd")) FILTER (
            WHERE "status" = ${settled}
            AND "settledAt" IS NOT NULL), 0)::bigint AS "cost"
        FROM "research_job_charges"
        WHERE "jobId" = ${jobId} AND "lineKey" = ANY(ARRAY[${keys}]::text[])
        GROUP BY "lineKey" ORDER BY "lineKey"`
        .returnsRow({
          key: 'pg/text@1',
          tried: 'pg/int8@1',
          done: 'pg/int8@1',
          cost: 'pg/int8@1',
        })
        .build(),
    );
    return rows.map((row) => ({
      key: row.key as DeepResearchPriceLineKey,
      costMicroUsd: Number(row.cost),
      tried: Number(row.tried),
      done: Number(row.done),
    }));
  }

  /** The row while its money is still undecided, read after the job row is locked. */
  private async lockOpen(
    tx: PrismaSession,
    jobId: string,
    operationId: string,
  ): Promise<{
    id: string;
    status: ResearchChargeStatus;
    maxMicroUsd: bigint;
    fromReserve: boolean;
    capped: boolean;
  } | null> {
    const [job] = await tx.query(
      tx.raw
        .sql`SELECT "maxCostMicroUsd" IS NOT NULL AS "capped" FROM "research_jobs" WHERE "id" = ${jobId} FOR UPDATE`
        .returnsRow({ capped: 'pg/bool@1' })
        .build(),
    );
    const row = await tx.orm.public.ResearchJobCharge.where({ jobId, operationId })
      .where((charge) =>
        charge.status.in([ResearchChargeStatus.HELD, ResearchChargeStatus.UNKNOWN]),
      )
      .select('id', 'status', 'maxMicroUsd', 'fromReserve')
      .first();
    return row === null ? null : { ...row, capped: job?.capped ?? true };
  }

  /** Ends one hold. What a report call held and did not use goes back to the money kept for the report. */
  private async endHold(
    tx: PrismaSession,
    jobId: string,
    row: { maxMicroUsd: bigint; fromReserve: boolean; capped: boolean },
    cost: bigint,
  ): Promise<void> {
    await this.giveBack(tx, jobId, row.maxMicroUsd);
    if (row.fromReserve && row.capped && cost < row.maxMicroUsd) {
      await tx.orm.public.ResearchJob.where({ id: jobId }).updateAndCount((job, { fns }) => ({
        finalizationReserveMicroUsd: fns.add(
          job.finalizationReserveMicroUsd,
          row.maxMicroUsd - cost,
        ),
      }));
    }
  }

  private async giveBack(tx: PrismaSession, jobId: string, microUsd: bigint): Promise<void> {
    await tx.orm.public.ResearchJob.where({ id: jobId }).updateAndCount((job, { fns }) => ({
      heldMicroUsd: fns.subtract(job.heldMicroUsd, microUsd),
    }));
  }
}
