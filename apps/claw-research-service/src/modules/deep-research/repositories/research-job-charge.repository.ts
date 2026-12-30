import { Injectable } from '@nestjs/common';
import { DeepResearchPriceLineKey } from '@claw/shared-types';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type Prisma, ResearchChargeStatus, ResearchJobStatus } from '../../../generated/prisma';
import { DeepJobHoldResult } from '../enums/deep-job-hold-result.enum';
import { ACTIVE_JOB_STATUSES } from '../utilities/deep-job-queries.utility';
import type { DeepJobOptionTotals } from '../types/deep-job-money.types';
import type { DeepChargeHoldInput } from '../types/deep-ledger.types';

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
    return this.prisma.$transaction(async (tx) => {
      const won = await tx.$executeRaw`
        UPDATE "research_jobs" SET "heldMicroUsd" = "heldMicroUsd" + ${max}
        WHERE "id" = ${jobId} AND "leaseToken" = ${leaseToken}
          AND "status" = ${ResearchJobStatus.RUNNING}::"ResearchJobStatus"
          AND ("maxCostMicroUsd" IS NULL
            OR "costMicroUsd" + "heldMicroUsd" + "finalizationReserveMicroUsd" + ${max} <= "maxCostMicroUsd")`;
      if (won !== 1) {
        return DeepJobHoldResult.NO_ROOM;
      }
      const row = await tx.researchJobCharge.findUnique({
        where: { jobId_operationId: { jobId, operationId } },
      });
      if (row !== null && row.status !== ResearchChargeStatus.RELEASED) {
        await this.giveBack(tx, jobId, max);
        return DeepJobHoldResult.REPEAT;
      }
      const held = {
        lineKey: input.lineKey,
        status: ResearchChargeStatus.HELD,
        maxMicroUsd: max,
        costMicroUsd: null,
        settledAt: null,
      };
      await tx.researchJobCharge.upsert({
        where: { jobId_operationId: { jobId, operationId } },
        create: { jobId, operationId, ...held },
        update: held,
      });
      return DeepJobHoldResult.HELD;
    });
  }

  /**
   * The call ran: its hold ends and its cost is the job's. Once. The owner never pays more than was held: the row keeps
   * the real cost, the job gets at most the hold (a job without a cap holds nothing and gets the real cost). A cost that
   * arrives after the job was settled, or after settlement closed the call, stays on its row only (the platform's).
   */
  async settle(jobId: string, operationId: string, costMicroUsd: number): Promise<boolean> {
    const cost = BigInt(costMicroUsd);
    return this.prisma.$transaction(async (tx) => {
      const row = await this.lockOpen(tx, jobId, operationId);
      if (row === null) {
        return false;
      }
      await tx.researchJobCharge.update({
        where: { id: row.id },
        data: { status: ResearchChargeStatus.SETTLED, costMicroUsd: cost, settledAt: new Date() },
      });
      await this.giveBack(tx, jobId, row.maxMicroUsd);
      await tx.researchJob.updateMany({
        where: {
          id: jobId,
          settledAt: null,
          // An ended job's unknown call was already left out of what auth-service is told.
          ...(row.status === ResearchChargeStatus.UNKNOWN
            ? { status: { in: ACTIVE_JOB_STATUSES } }
            : {}),
        },
        data: {
          costMicroUsd: {
            increment: row.capped && cost > row.maxMicroUsd ? row.maxMicroUsd : cost,
          },
        },
      });
      return true;
    });
  }

  /** The call was not sent, or the vendor turned it away unbilled: nothing is owed. */
  async release(jobId: string, operationId: string): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const row = await this.lockOpen(tx, jobId, operationId);
      if (row === null || row.status !== ResearchChargeStatus.HELD) {
        return false;
      }
      await tx.researchJobCharge.update({
        where: { id: row.id },
        data: { status: ResearchChargeStatus.RELEASED, settledAt: new Date() },
      });
      await this.giveBack(tx, jobId, row.maxMicroUsd);
      return true;
    });
  }

  /**
   * Sent, and nobody knows whether it will be billed: the hold stays, the owner is not charged, and `costMicroUsd`
   * records what the platform may have to carry.
   */
  async unknown(jobId: string, operationId: string, costMicroUsd: number | null): Promise<boolean> {
    const moved = await this.prisma.researchJobCharge.updateMany({
      where: { jobId, operationId, status: ResearchChargeStatus.HELD },
      data: {
        status: ResearchChargeStatus.UNKNOWN,
        costMicroUsd: costMicroUsd === null ? null : BigInt(costMicroUsd),
      },
    });
    return moved.count === 1;
  }

  /**
   * Ends the booking of an ended job: a row still held was never booked and stays unpaid by the owner. The job row is
   * locked first, so a late booking is either wholly before this (and in the job's cost) or finds the call closed.
   */
  async closeOpen(jobId: string): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM "research_jobs" WHERE "id" = ${jobId} FOR UPDATE`;
      const moved = await tx.researchJobCharge.updateMany({
        where: { jobId, status: ResearchChargeStatus.HELD },
        data: { status: ResearchChargeStatus.UNKNOWN },
      });
      return moved.count;
    });
  }

  /**
   * The calls of each option, added up. A call booked after `endedAt` is tried but not done: what the job cost was
   * already decided. The base part is not here: it is whatever of the job's cost no option used.
   */
  async optionTotals(jobId: string, endedAt: Date | null): Promise<DeepJobOptionTotals[]> {
    const options = Object.values(DeepResearchPriceLineKey).filter(
      (key) => key !== DeepResearchPriceLineKey.BASE,
    );
    const until = endedAt ?? new Date();
    const rows = await this.prisma.$queryRaw<
      Array<{ key: DeepResearchPriceLineKey; cost: bigint; tried: bigint; done: bigint }>
    >`
      SELECT "lineKey" AS "key",
        COUNT(*) FILTER (WHERE "status" <> ${ResearchChargeStatus.HELD}::"ResearchChargeStatus") AS "tried",
        COUNT(*) FILTER (WHERE "status" = ${ResearchChargeStatus.SETTLED}::"ResearchChargeStatus"
          AND "settledAt" <= ${until}) AS "done",
        COALESCE(SUM(LEAST("costMicroUsd", "maxMicroUsd")) FILTER (
          WHERE "status" = ${ResearchChargeStatus.SETTLED}::"ResearchChargeStatus"
          AND "settledAt" <= ${until}), 0)::bigint AS "cost"
      FROM "research_job_charges"
      WHERE "jobId" = ${jobId} AND "lineKey" = ANY(${options})
      GROUP BY "lineKey" ORDER BY "lineKey"`;
    return rows.map((row) => ({
      key: row.key,
      costMicroUsd: Number(row.cost),
      tried: Number(row.tried),
      done: Number(row.done),
    }));
  }

  /** The row while its money is still undecided, read after the job row is locked. */
  private async lockOpen(
    tx: Prisma.TransactionClient,
    jobId: string,
    operationId: string,
  ): Promise<{
    id: string;
    status: ResearchChargeStatus;
    maxMicroUsd: bigint;
    capped: boolean;
  } | null> {
    const [job] = await tx.$queryRaw<Array<{ capped: boolean }>>`
      SELECT "maxCostMicroUsd" IS NOT NULL AS "capped" FROM "research_jobs" WHERE "id" = ${jobId} FOR UPDATE`;
    const row = await tx.researchJobCharge.findFirst({
      where: {
        jobId,
        operationId,
        status: { in: [ResearchChargeStatus.HELD, ResearchChargeStatus.UNKNOWN] },
      },
      select: { id: true, status: true, maxMicroUsd: true },
    });
    return row === null ? null : { ...row, capped: job?.capped ?? true };
  }

  private async giveBack(
    tx: Prisma.TransactionClient,
    jobId: string,
    microUsd: bigint,
  ): Promise<void> {
    await tx.researchJob.updateMany({
      where: { id: jobId },
      data: { heldMicroUsd: { decrement: microUsd } },
    });
  }
}
