import { Injectable } from '@nestjs/common';

import {
  type HighlightModelCall,
  type LiveOwedOutcome,
  Prisma,
} from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { LiveOwedChargeInput } from '../../../billing/types/live-billing.types';
import type { HighlightRecordedCallInput } from '../types/highlight-models.types';

/** `highlight_model_calls`: one answered pick call per request id. */
@Injectable()
export class HighlightModelCallRepository {
  constructor(private readonly prisma: PrismaService) {}

  findByRequestId(requestId: string): Promise<HighlightModelCall | null> {
    return this.prisma.highlightModelCall.findUnique({ where: { requestId } });
  }

  /**
   * False when the request id already has a record: the first one stands. A reply whose charge is
   * still pending is written as owed in the same transaction, so it is collected even if nothing
   * ever asks again (ADR-280).
   */
  record(
    input: HighlightRecordedCallInput,
    owed: LiveOwedChargeInput | null = null,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const created = await tx.highlightModelCall.createMany({
        data: [input],
        skipDuplicates: true,
      });
      if (created.count !== 1) return false;
      if (owed !== null) await tx.liveOwedCharge.createMany({ data: [owed], skipDuplicates: true });
      return true;
    });
  }

  /** Ends the owed row of a pick, once: collected, or nothing to collect. */
  async endOwed(chargeKey: string, outcome: LiveOwedOutcome): Promise<void> {
    await this.prisma.liveOwedCharge.updateMany({
      where: { chargeKey, settledAt: null },
      data: { settledAt: new Date(), outcome },
    });
  }

  /** A recorded reply's hold is settled: what it counts now, and nothing left to charge. */
  async markSettled(
    requestId: string,
    costMicroUsd: bigint | null,
    counted: bigint,
  ): Promise<void> {
    await this.prisma.highlightModelCall.updateMany({
      where: { requestId },
      data: {
        pendingSettlement: Prisma.DbNull,
        chargedMicroUsd: counted,
        costDisclosed: costMicroUsd !== null,
      },
    });
  }

  /** The usable replies one model gave this job. */
  countForModel(jobId: string, provider: string, model: string): Promise<number> {
    return this.prisma.highlightModelCall.count({ where: { jobId, provider, model } });
  }

  /** The plan a job was admitted under; it says who pays the job's picks and which daily cap. */
  async jobPlanSlug(jobId: string): Promise<string | null> {
    const job = await this.prisma.highlightJob.findUnique({
      where: { id: jobId },
      select: { planSlug: true },
    });
    return job?.planSlug ?? null;
  }
}
