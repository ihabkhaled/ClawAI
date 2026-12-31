import { Injectable } from '@nestjs/common';
import { DeepResearchPriceLineKey } from '@claw/shared-types';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type Prisma, ResearchChargeStatus, ResearchJobStatus } from '../../../generated/prisma';
import { DeepJobHoldResult } from '../enums/deep-job-hold-result.enum';
import type {
  DeepReportCharge,
  DeepReportChargeKey,
  DeepReportHold,
  DeepReportHoldInput,
} from '../types/deep-report-funding.types';
import { chargeUseOf } from '../utilities/deep-charge-use.utility';
import { optionCapsOf } from '../utilities/deep-job-money.utility';
import { DEEP_REPORT_CALLS } from '../constants/deep-report-calls.constants';

/**
 * The calls of a job's report writer in the job's ledger. They are held against the money kept for the report and
 * nothing else, only while the job waits for its report. `ResearchJobChargeRepository` ends them like any other call.
 */
@Injectable()
export class ResearchJobReportChargeRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * One statement moves the hold out of the reserve, so two calls at once can never spend the same money. The row of
   * the call is written with it, and an operation that ever had a row is never granted again.
   */
  async hold(input: DeepReportHoldInput): Promise<DeepReportHold> {
    const { jobId, operationId } = input;
    const max = BigInt(input.maxMicroUsd);
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM "research_jobs" WHERE "id" = ${jobId} FOR UPDATE`;
      const known = await tx.researchJobCharge.findUnique({
        where: { jobId_operationId: { jobId, operationId } },
        select: { id: true },
      });
      if (known !== null) {
        return { result: DeepJobHoldResult.REPEAT };
      }
      if (input.lineKey !== undefined) {
        return this.holdOnOption(tx, input, input.lineKey);
      }
      const moved = await tx.$executeRaw`
        UPDATE "research_jobs" SET "heldMicroUsd" = "heldMicroUsd" + ${max},
          "finalizationReserveMicroUsd" = CASE WHEN "maxCostMicroUsd" IS NULL
            THEN "finalizationReserveMicroUsd" ELSE "finalizationReserveMicroUsd" - ${max} END
        WHERE "id" = ${jobId} AND "status" = ${ResearchJobStatus.WRITING}::"ResearchJobStatus"
          AND "cancelRequested" = false AND "deletedAt" IS NULL AND "settledAt" IS NULL
          AND ("maxCostMicroUsd" IS NULL OR "finalizationReserveMicroUsd" >= ${max})`;
      if (moved !== 1) {
        return { result: DeepJobHoldResult.NO_ROOM };
      }
      const row = await tx.researchJobCharge.create({
        data: {
          jobId,
          operationId,
          lineKey: DeepResearchPriceLineKey.BASE,
          fromReserve: true,
          maxMicroUsd: max,
          modelRates: input.modelRates as Prisma.InputJsonObject,
          createdAt: input.createdAt ?? new Date(),
        },
        select: { id: true },
      });
      return { result: DeepJobHoldResult.HELD, grantId: row.id };
    });
  }

  /** A call of an option: within its cap, under the job's row lock, and never from the report's money. */
  private async holdOnOption(
    tx: Prisma.TransactionClient,
    input: DeepReportHoldInput,
    lineKey: DeepResearchPriceLineKey,
  ): Promise<DeepReportHold> {
    const { jobId, operationId } = input;
    const max = BigInt(input.maxMicroUsd);
    const job = await tx.researchJob.findUnique({
      where: { id: jobId },
      select: { optionCaps: true },
    });
    const used = await tx.researchJobCharge.findMany({
      where: { jobId, lineKey },
      select: { status: true, maxMicroUsd: true, costMicroUsd: true },
    });
    const cap = optionCapsOf(job?.optionCaps).get(lineKey);
    if (cap === undefined || used.reduce((sum, row) => sum + chargeUseOf(row), 0n) + max > cap) {
      return { result: DeepJobHoldResult.NO_ROOM };
    }
    const moved = await tx.$executeRaw`
      UPDATE "research_jobs" SET "heldMicroUsd" = "heldMicroUsd" + ${max}
      WHERE "id" = ${jobId} AND "status" = ${ResearchJobStatus.WRITING}::"ResearchJobStatus"
        AND "cancelRequested" = false AND "deletedAt" IS NULL AND "settledAt" IS NULL`;
    if (moved !== 1) {
      return { result: DeepJobHoldResult.NO_ROOM };
    }
    const row = await tx.researchJobCharge.create({
      data: {
        jobId,
        operationId,
        lineKey,
        maxMicroUsd: max,
        modelRates: input.modelRates as Prisma.InputJsonObject,
        createdAt: input.createdAt ?? new Date(),
      },
      select: { id: true },
    });
    return { result: DeepJobHoldResult.HELD, grantId: row.id };
  }

  /** One granted call; null when this job never got that grant, or was never granted that operation. */
  async find(jobId: string, key: DeepReportChargeKey): Promise<DeepReportCharge | null> {
    return this.prisma.researchJobCharge.findFirst({
      where: {
        ...('grantId' in key ? { id: key.grantId } : { operationId: key.operationId }),
        jobId,
        ...DEEP_REPORT_CALLS,
      },
      select: {
        id: true,
        operationId: true,
        status: true,
        maxMicroUsd: true,
        createdAt: true,
        modelRates: true,
      },
    });
  }

  /** Report calls whose end chat-service has not told yet. */
  async countHeld(jobId: string): Promise<number> {
    return this.prisma.researchJobCharge.count({
      where: { jobId, status: ResearchChargeStatus.HELD, ...DEEP_REPORT_CALLS },
    });
  }
}
