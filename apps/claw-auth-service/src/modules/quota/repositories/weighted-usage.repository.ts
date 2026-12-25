import { Injectable } from '@nestjs/common';
import { type WeightedUsagePeriodField } from '../../../common/enums/weighted-usage-period-field.enum';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  type Prisma,
  type WeightedUsageRecord,
  WeightedUsageState,
} from '../../../generated/prisma';
import { buildPeriodKeys } from '../utilities/quota-reservation.utility';
import { utcMonthKey, utcMonthKeysBetween } from '../../../common/utilities/period-key.utility';
import { findPaidWindow } from '../../plans/utilities/paid-window.utility';
import { type ProviderCostAggregateRow } from '../types/provider-cost.types';
import { randomUUID } from 'node:crypto';
import { toStoredClientKind } from '../../../common/utilities/stored-client-kind.utility';
import {
  type PlatformCostRow,
  type SettledUsageInput,
  type WeightedFinalizeInput,
  type WeightedReservationInput,
} from '../types/quota.types';

@Injectable()
export class WeightedUsageRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createReservation(params: {
    reservationId: string;
    input: WeightedReservationInput;
    dayKey: string;
    weekKey: string;
    monthKey: string;
  }): Promise<WeightedUsageRecord> {
    return this.prisma.weightedUsageRecord.create({
      data: {
        reservationId: params.reservationId,
        userId: params.input.userId,
        planId: params.input.planId,
        requestId: params.input.requestId,
        provider: params.input.provider,
        model: params.input.model,
        workflow: params.input.workflow,
        clientKind: toStoredClientKind(params.input.clientKind),
        weightedTokens: params.input.estimatedWeightedTokens,
        estimatedCostMicroUsd: params.input.estimatedCostMicroUsd,
        isPayg: params.input.isPayg,
        creditGrantMicroUsd: params.input.creditGrantMicroUsd,
        creditPurchasedMicroUsd: params.input.creditPurchasedMicroUsd,
        isFreeAllowance: params.input.isFreeAllowance ?? false,
        state: WeightedUsageState.RESERVED,
        dayKey: params.dayKey,
        weekKey: params.weekKey,
        monthKey: params.monthKey,
        billingPeriodKey: params.input.billingPeriodKey,
      },
    });
  }

  // The legacy /internal/quota/finalize path never opened a weighted
  // reservation, so the ledger that usage attribution reads stayed empty and
  // the breakdown returned zeros. This writes the settled request directly as
  // FINALIZED with no reserved estimate, leaving cost-ceiling sums untouched.
  // The settled cost and the cache and reasoning slices are recorded when the
  // caller supplies them.
  async recordSettledUsage(input: SettledUsageInput): Promise<WeightedUsageRecord> {
    const reservationId = randomUUID();
    return this.prisma.weightedUsageRecord.create({
      data: {
        reservationId,
        requestId: reservationId,
        userId: input.userId,
        planId: input.planId,
        provider: input.provider,
        model: input.model,
        rawInputTokens: input.rawInputTokens,
        rawCachedTokens: input.rawCachedTokens ?? 0,
        rawCacheWriteTokens: input.rawCacheWriteTokens ?? 0,
        rawReasoningTokens: input.rawReasoningTokens ?? 0,
        rawOutputTokens: input.rawOutputTokens,
        weightedTokens: input.weightedTokens,
        ...(input.actualCostMicroUsd === undefined
          ? {}
          : { actualCostMicroUsd: input.actualCostMicroUsd }),
        clientKind: toStoredClientKind(input.clientKind),
        state: WeightedUsageState.FINALIZED,
        dayKey: input.dayKey,
        weekKey: input.weekKey,
        monthKey: input.monthKey,
        finalizedAt: new Date(),
      },
    });
  }

  async findByReservationId(reservationId: string): Promise<WeightedUsageRecord | null> {
    return this.prisma.weightedUsageRecord.findUnique({ where: { reservationId } });
  }

  async finalize(input: WeightedFinalizeInput): Promise<WeightedUsageRecord | null> {
    return this.prisma.weightedUsageRecord.update({
      where: { reservationId: input.reservationId },
      data: {
        rawInputTokens: input.rawInputTokens,
        rawCachedTokens: input.rawCachedTokens,
        rawCacheWriteTokens: input.rawCacheWriteTokens ?? 0,
        rawReasoningTokens: input.rawReasoningTokens,
        rawOutputTokens: input.rawOutputTokens,
        toolCallCount: input.toolCallCount,
        weightedTokens: input.actualWeightedTokens,
        actualCostMicroUsd: input.actualCostMicroUsd,
        ...(input.mediaMarginBps === undefined ? {} : { mediaMarginBps: input.mediaMarginBps }),
        ...(input.chargedMicroUsd === undefined ? {} : { chargedMicroUsd: input.chargedMicroUsd }),
        state: WeightedUsageState.FINALIZED,
        finalizedAt: new Date(),
      },
    });
  }

  /** How many of these ids are settled holds of this user: credit, free allowance or platform-paid. */
  async countSettledHolds(userId: string, reservationIds: string[]): Promise<number> {
    return this.prisma.weightedUsageRecord.count({
      where: {
        userId,
        reservationId: { in: reservationIds },
        state: WeightedUsageState.FINALIZED,
      },
    });
  }

  // Returns how many rows actually moved. A caller that gives money back MUST
  // gate on this: a second release of the same reservation matches nothing and
  // must be a no-op, not a second refund.
  // `tx` is the wallet transaction the state change must share (see CreditStateGate); without it the change stands alone.
  async markReleased(reservationId: string, tx?: Prisma.TransactionClient): Promise<number> {
    const result = await (tx ?? this.prisma).weightedUsageRecord.updateMany({
      where: { reservationId, state: WeightedUsageState.RESERVED },
      data: { state: WeightedUsageState.RELEASED, finalizedAt: new Date() },
    });
    return result.count;
  }

  // Same conditional shape as markReleased, for the same reason: finalizing a
  // reservation twice would settle the same hold twice.
  async markFinalized(
    input: WeightedFinalizeInput,
    tx?: Prisma.TransactionClient,
  ): Promise<number> {
    const result = await (tx ?? this.prisma).weightedUsageRecord.updateMany({
      where: { reservationId: input.reservationId, state: WeightedUsageState.RESERVED },
      data: {
        rawInputTokens: input.rawInputTokens,
        rawCachedTokens: input.rawCachedTokens,
        rawCacheWriteTokens: input.rawCacheWriteTokens ?? 0,
        rawReasoningTokens: input.rawReasoningTokens,
        rawOutputTokens: input.rawOutputTokens,
        toolCallCount: input.toolCallCount,
        weightedTokens: input.actualWeightedTokens,
        actualCostMicroUsd: input.actualCostMicroUsd,
        ...(input.mediaMarginBps === undefined ? {} : { mediaMarginBps: input.mediaMarginBps }),
        ...(input.chargedMicroUsd === undefined ? {} : { chargedMicroUsd: input.chargedMicroUsd }),
        state: WeightedUsageState.FINALIZED,
        finalizedAt: new Date(),
      },
    });
    return result.count;
  }

  // A settle that came after the sweeper gave the hold back (late settle). The row stays RELEASED; only the
  // cost columns are filled, and only once, so a repeated late settle cannot overwrite the first figures.
  async recordLateSettleCost(input: {
    reservationId: string;
    actualCostMicroUsd: bigint;
    mediaMarginBps: number | null;
    chargedMicroUsd: bigint;
  }): Promise<number> {
    const result = await this.prisma.weightedUsageRecord.updateMany({
      where: {
        reservationId: input.reservationId,
        state: WeightedUsageState.RELEASED,
        actualCostMicroUsd: null,
      },
      data: {
        actualCostMicroUsd: input.actualCostMicroUsd,
        mediaMarginBps: input.mediaMarginBps,
        chargedMicroUsd: input.chargedMicroUsd,
      },
    });
    return result.count;
  }

  // Open PAYG holds a request abandoned. Ordered oldest-first so a sweep that
  // hits its batch ceiling always reclaims the money that has been stuck
  // longest, instead of starving it behind newer rows.
  async findExpiredPaygReservations(olderThan: Date, take: number): Promise<WeightedUsageRecord[]> {
    return this.prisma.weightedUsageRecord.findMany({
      where: {
        isPayg: true,
        state: WeightedUsageState.RESERVED,
        createdAt: { lt: olderThan },
      },
      orderBy: { createdAt: 'asc' },
      take,
    });
  }

  // The idempotency lookup behind `reserve` being safe to retry: a resent
  // request must reuse its hold instead of taking a second one against the same
  // wallet.
  async findOpenPaygReservation(
    userId: string,
    requestId: string,
  ): Promise<WeightedUsageRecord | null> {
    return this.prisma.weightedUsageRecord.findFirst({
      where: { userId, requestId, isPayg: true, state: WeightedUsageState.RESERVED },
      orderBy: { createdAt: 'desc' },
    });
  }

  // Whether the user already paid under this id: a settled hold, or one the sweeper gave back and a late
  // settle charged. A hold released uncharged does not count.
  async hasChargedPaygRequest(userId: string, requestId: string): Promise<boolean> {
    const count = await this.prisma.weightedUsageRecord.count({
      where: {
        userId,
        requestId,
        isPayg: true,
        OR: [
          { state: WeightedUsageState.FINALIZED },
          { state: WeightedUsageState.RELEASED, chargedMicroUsd: { gt: 0n } },
        ],
      },
    });
    return count > 0;
  }

  /**
   * The cost of one platform-paid call that took no hold. The database keeps one row per request id, so a repeat
   * answers `false` and changes nothing. No wallet, no ledger.
   */
  async createPlatformCost(row: PlatformCostRow): Promise<boolean> {
    const { count } = await this.prisma.weightedUsageRecord.createMany({
      data: [
        {
          userId: row.userId,
          reservationId: randomUUID(),
          requestId: row.requestId,
          platformCostKey: row.requestId,
          provider: row.provider,
          model: row.model,
          workflow: row.surface,
          isPayg: false,
          state: WeightedUsageState.FINALIZED,
          estimatedCostMicroUsd: row.costMicroUsd,
          actualCostMicroUsd: row.costMicroUsd,
          createdAt: row.occurredAt,
          finalizedAt: row.occurredAt,
          ...buildPeriodKeys(row.occurredAt),
        },
      ],
      skipDuplicates: true,
    });
    return count === 1;
  }

  async findPlatformCost(requestId: string): Promise<WeightedUsageRecord | null> {
    return this.prisma.weightedUsageRecord.findUnique({ where: { platformCostKey: requestId } });
  }

  /** The open cost record of a platform-paid call, so a repeated request id writes one. */
  async findOpenPlatformReservation(
    userId: string,
    requestId: string,
  ): Promise<WeightedUsageRecord | null> {
    return this.prisma.weightedUsageRecord.findFirst({
      where: { userId, requestId, isPayg: false, state: WeightedUsageState.RESERVED },
    });
  }

  async deleteByReservationId(reservationId: string): Promise<void> {
    await this.prisma.weightedUsageRecord.deleteMany({ where: { reservationId } });
  }

  // Durable truth for a window, used by the reconciliation job to rebuild or
  // verify the Redis counters rather than trusting them indefinitely.
  async sumWeightedTokens(params: {
    userId: string;
    field: WeightedUsagePeriodField;
    periodKey: string;
  }): Promise<number> {
    const result = await this.prisma.weightedUsageRecord.aggregate({
      _sum: { weightedTokens: true },
      where: {
        userId: params.userId,
        [params.field]: params.periodKey,
        state: { in: [WeightedUsageState.RESERVED, WeightedUsageState.FINALIZED] },
      },
    });
    return result._sum.weightedTokens ?? 0;
  }

  /**
   * What the platform itself paid the providers for this user in the month the money limit counts
   * (REQ-QUOTA-001): the paid month of a paying user (from the payment), else the UTC calendar month. Usage paid from the
   * user's own credit is left out; a free request on a credit connector is kept on that same path (`isPayg`) but the
   * platform paid it, so it counts. A settled row counts at its actual cost. A platform-paid call that is still
   * running, or whose settlement never came, counts at the cost expected at admission, so neither a burst of calls
   * nor a lost settlement is free; an open credit hold is bounded by the wallet and adds nothing.
   * Served by the (user_id, month_key) index: it runs on every message.
   */
  async sumPlatformCostMicroUsd(userId: string, now: Date): Promise<bigint> {
    const paid = await findPaidWindow(this.prisma, userId, now);
    const month =
      paid === null
        ? { monthKey: utcMonthKey(now) }
        : {
            monthKey: { in: utcMonthKeysBetween(paid.countFrom, now) },
            createdAt: { gte: paid.countFrom },
          };
    const [settled, open] = await Promise.all([
      this.prisma.weightedUsageRecord.aggregate({
        _sum: { actualCostMicroUsd: true },
        where: { userId, ...month, OR: [{ isPayg: false }, { isFreeAllowance: true }] },
      }),
      this.prisma.weightedUsageRecord.aggregate({
        _sum: { estimatedCostMicroUsd: true },
        where: { userId, ...month, isPayg: false, state: WeightedUsageState.RESERVED },
      }),
    ]);
    return (settled._sum.actualCostMicroUsd ?? 0n) + (open._sum.estimatedCostMicroUsd ?? 0n);
  }

  async aggregateProviderCosts(from: Date): Promise<ProviderCostAggregateRow[]> {
    return this.prisma.$queryRaw<ProviderCostAggregateRow[]>`
      SELECT
        plan_id AS "planId",
        COALESCE(SUM(COALESCE(actual_cost_micro_usd, estimated_cost_micro_usd)), 0) AS "costMicroUsd"
      FROM weighted_usage_records
      WHERE created_at >= ${from}
        AND state IN ('RESERVED', 'FINALIZED')
      GROUP BY plan_id
      ORDER BY plan_id ASC NULLS LAST
    `;
  }
}
