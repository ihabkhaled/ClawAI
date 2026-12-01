import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import {
  HIGHLIGHT_BUDGET_LOCK_PREFIX,
  HIGHLIGHT_PLATFORM_UNKNOWN_COST_MICRO_USD,
} from '../constants/highlight-models.constants';
import { HighlightBudgetOutcome } from '../enums/highlight-budget-outcome.enum';
import type {
  HighlightBudgetClaim,
  HighlightBudgetClient,
  HighlightBudgetSettlement,
  HighlightPlatformSpend,
} from '../types/highlight-models.types';

/**
 * `highlight_provider_costs` as the platform's daily ledger. A reservation IS the cost row, written
 * with the call's maximum before the call: so calls in flight are counted, and a crash leaves the
 * maximum counted rather than nothing.
 */
@Injectable()
export class HighlightPlatformBudgetRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Checks the dial limit and the cap and writes the reservation, one at a time per bucket across
   * every replica (a transaction-scoped advisory lock).
   */
  claim(claim: HighlightBudgetClaim): Promise<HighlightBudgetOutcome> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${HIGHLIGHT_BUDGET_LOCK_PREFIX}${claim.bucket}`}, 0))`;
      if (claim.dialLimit !== undefined) {
        const dialled = await tx.highlightProviderCost.count({
          where: { idempotencyKey: { startsWith: claim.dialLimit.keyPrefix } },
        });
        if (dialled >= claim.dialLimit.max) return HighlightBudgetOutcome.DIALLED_OUT;
      }
      const spent = this.total(await this.spendIn(tx, claim.freeJob, claim.since));
      if (spent + claim.reservedMicroUsd > claim.capMicroUsd) {
        return HighlightBudgetOutcome.BUDGET_SPENT;
      }
      await tx.highlightProviderCost.create({
        data: {
          ...claim.row,
          freeJob: claim.freeJob,
          costMicroUsd: claim.reservedMicroUsd,
          succeeded: false,
        },
      });
      return HighlightBudgetOutcome.RESERVED;
    });
  }

  async settle(idempotencyKey: string, facts: HighlightBudgetSettlement): Promise<void> {
    await this.prisma.highlightProviderCost.updateMany({ where: { idempotencyKey }, data: facts });
  }

  /** The unusable replies one model gave this job, billed picks and Free picks alike. */
  countUnusable(jobId: string, provider: string, model: string): Promise<number> {
    return this.prisma.highlightProviderCost.count({
      where: { jobId, provider, model, unusableReply: true },
    });
  }

  /** What one user's unpaid calls cost since `since`, deleted jobs included. */
  async absorbedMicroUsd(userId: string, since: Date): Promise<bigint> {
    const where = { absorbedUserId: userId, createdAt: { gte: since } };
    const known = await this.prisma.highlightProviderCost.aggregate({
      where,
      _sum: { costMicroUsd: true },
    });
    const unknownCalls = await this.prisma.highlightProviderCost.count({
      where: { ...where, costMicroUsd: null },
    });
    return this.total({ knownMicroUsd: known._sum.costMicroUsd ?? 0n, unknownCalls });
  }

  async remove(idempotencyKey: string): Promise<void> {
    await this.prisma.highlightProviderCost.deleteMany({ where: { idempotencyKey } });
  }

  /** What one bucket counts since `since`: unknown costs at the fixed figure, never zero. */
  async spentMicroUsd(freeJob: boolean, since: Date): Promise<bigint> {
    return this.total(await this.spendIn(this.prisma, freeJob, since));
  }

  private async spendIn(
    client: HighlightBudgetClient,
    freeJob: boolean,
    since: Date,
  ): Promise<HighlightPlatformSpend> {
    const known = await client.highlightProviderCost.aggregate({
      where: { freeJob, createdAt: { gte: since } },
      _sum: { costMicroUsd: true },
    });
    const unknownCalls = await client.highlightProviderCost.count({
      where: { freeJob, createdAt: { gte: since }, costMicroUsd: null },
    });
    return { knownMicroUsd: known._sum.costMicroUsd ?? 0n, unknownCalls };
  }

  private total(spend: HighlightPlatformSpend): bigint {
    return (
      spend.knownMicroUsd + BigInt(spend.unknownCalls) * HIGHLIGHT_PLATFORM_UNKNOWN_COST_MICRO_USD
    );
  }
}
