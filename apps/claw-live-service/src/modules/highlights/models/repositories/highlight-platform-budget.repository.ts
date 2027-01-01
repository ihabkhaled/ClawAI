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
    return this.prisma.transaction(async (tx) => {
      const bucketLock = `${HIGHLIGHT_BUDGET_LOCK_PREFIX}${claim.bucket}`;
      await tx.execute(
        tx.raw.sql`SELECT pg_advisory_xact_lock(hashtextextended(${bucketLock}, 0))`
          .affectedCount()
          .build(),
      );
      const { dialLimit } = claim;
      if (dialLimit !== undefined) {
        const dialled = (
          await tx.orm.public.HighlightProviderCost.where((cost) =>
            cost.idempotencyKey.like(`${dialLimit.keyPrefix}%`),
          ).aggregate((agg) => ({ total: agg.count() }))
        ).total;
        if (dialled >= dialLimit.max) return HighlightBudgetOutcome.DIALLED_OUT;
      }
      const spent = this.total(await this.spendIn(tx, claim.freeJob, claim.since));
      if (spent + claim.reservedMicroUsd > claim.capMicroUsd) {
        return HighlightBudgetOutcome.BUDGET_SPENT;
      }
      await tx.orm.public.HighlightProviderCost.create({
        ...claim.row,
        freeJob: claim.freeJob,
        costMicroUsd: claim.reservedMicroUsd,
        succeeded: false,
      });
      return HighlightBudgetOutcome.RESERVED;
    });
  }

  async settle(idempotencyKey: string, facts: HighlightBudgetSettlement): Promise<void> {
    await this.prisma.orm.public.HighlightProviderCost.where({ idempotencyKey }).updateAndCount(
      facts,
    );
  }

  /** The unusable replies one model gave this job, billed picks and Free picks alike. */
  countUnusable(jobId: string, provider: string, model: string): Promise<number> {
    return this.prisma.orm.public.HighlightProviderCost.where({
      jobId,
      provider,
      model,
      unusableReply: true,
    })
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  /** What one user's unpaid calls cost since `since`, deleted jobs included. */
  async absorbedMicroUsd(userId: string, since: Date): Promise<bigint> {
    const known = await this.prisma.orm.public.HighlightProviderCost.where({
      absorbedUserId: userId,
    })
      .where((cost) => cost.createdAt.gte(since))
      .aggregate((agg) => ({ sumCostMicroUsd: agg.sumBigInt('costMicroUsd') }));
    const { total: unknownCalls } = await this.prisma.orm.public.HighlightProviderCost.where({
      absorbedUserId: userId,
      costMicroUsd: null,
    })
      .where((cost) => cost.createdAt.gte(since))
      .aggregate((agg) => ({ total: agg.count() }));
    return this.total({ knownMicroUsd: known.sumCostMicroUsd ?? 0n, unknownCalls });
  }

  async remove(idempotencyKey: string): Promise<void> {
    await this.prisma.orm.public.HighlightProviderCost.where({ idempotencyKey }).deleteAndCount();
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
    const known = await client.orm.public.HighlightProviderCost.where({ freeJob })
      .where((cost) => cost.createdAt.gte(since))
      .aggregate((agg) => ({ sumCostMicroUsd: agg.sumBigInt('costMicroUsd') }));
    const unknownCalls = (
      await client.orm.public.HighlightProviderCost.where({ freeJob, costMicroUsd: null })
        .where((cost) => cost.createdAt.gte(since))
        .aggregate((agg) => ({ total: agg.count() }))
    ).total;
    return { knownMicroUsd: known.sumCostMicroUsd ?? 0n, unknownCalls };
  }

  private total(spend: HighlightPlatformSpend): bigint {
    return (
      spend.knownMicroUsd + BigInt(spend.unknownCalls) * HIGHLIGHT_PLATFORM_UNKNOWN_COST_MICRO_USD
    );
  }
}
