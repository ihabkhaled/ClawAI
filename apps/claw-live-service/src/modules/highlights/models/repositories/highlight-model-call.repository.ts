import { Injectable } from '@nestjs/common';

import type { HighlightModelCall } from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type {
  HighlightPlatformSpend,
  HighlightProviderCostInput,
  HighlightRecordedCallInput,
} from '../types/highlight-models.types';

/** `highlight_model_calls` (one answered pick call per request id) and the platform's cost rows. */
@Injectable()
export class HighlightModelCallRepository {
  constructor(private readonly prisma: PrismaService) {}

  findByRequestId(requestId: string): Promise<HighlightModelCall | null> {
    return this.prisma.highlightModelCall.findUnique({ where: { requestId } });
  }

  /** False when the request id already has a record: the first one stands. */
  async record(input: HighlightRecordedCallInput): Promise<boolean> {
    const created = await this.prisma.highlightModelCall.createMany({
      data: [input],
      skipDuplicates: true,
    });
    return created.count === 1;
  }

  async recordProviderCost(input: HighlightProviderCostInput): Promise<void> {
    await this.prisma.highlightProviderCost.create({ data: input });
  }

  /** The plan a job was admitted under; it says who pays the job's picks. */
  async jobPlanSlug(jobId: string): Promise<string | null> {
    const job = await this.prisma.highlightJob.findUnique({
      where: { id: jobId },
      select: { planSlug: true },
    });
    return job?.planSlug ?? null;
  }

  /** Cost rows whose key starts with `keyPrefix`: how often one thing was dialled. */
  countProviderCosts(keyPrefix: string): Promise<number> {
    return this.prisma.highlightProviderCost.count({
      where: { idempotencyKey: { startsWith: keyPrefix } },
    });
  }

  async platformSpendSince(since: Date): Promise<HighlightPlatformSpend> {
    const [known, unknownCalls] = await Promise.all([
      this.prisma.highlightProviderCost.aggregate({
        where: { createdAt: { gte: since } },
        _sum: { costMicroUsd: true },
      }),
      this.prisma.highlightProviderCost.count({
        where: { createdAt: { gte: since }, costMicroUsd: null },
      }),
    ]);
    return { knownMicroUsd: known._sum.costMicroUsd ?? 0n, unknownCalls };
  }
}
