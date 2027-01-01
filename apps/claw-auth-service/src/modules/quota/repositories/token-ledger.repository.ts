import { and } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type TokenUsageLedger } from '../../../generated/prisma';
import { type PrismaSession } from '../../../generated/prisma/client';
import { type TokenUsageBreakdown, type TokenUsageRangeInput } from '../types/quota.types';

@Injectable()
export class TokenLedgerRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findForDay(userId: string, date: string): Promise<TokenUsageLedger | null> {
    return this.prisma.orm.public.TokenUsageLedger.where({ userId, date }).first();
  }

  // The operator-facing sibling of sumTotalTokens: same indexed range scan,
  // every column instead of one. Kept separate rather than widening
  // sumTotalTokens because that one sits on the quota hot path, where three
  // extra SUMs buy nothing.
  async sumUsageBreakdown(params: TokenUsageRangeInput): Promise<TokenUsageBreakdown> {
    const result = await this.prisma.orm.public.TokenUsageLedger.where({ userId: params.userId })
      .where((ledger) => and(ledger.date.gte(params.fromDate), ledger.date.lte(params.throughDate)))
      .aggregate((agg) => ({
        sumInputTokens: agg.sum('inputTokens'),
        sumOutputTokens: agg.sum('outputTokens'),
        sumTotalTokens: agg.sum('totalTokens'),
        sumRequestCount: agg.sum('requestCount'),
        sumRefundedTokens: agg.sum('refundedTokens'),
      }));
    return {
      inputTokens: result.sumInputTokens ?? 0,
      outputTokens: result.sumOutputTokens ?? 0,
      totalTokens: result.sumTotalTokens ?? 0,
      requestCount: result.sumRequestCount ?? 0,
      refundedTokens: result.sumRefundedTokens ?? 0,
    };
  }

  async sumTotalTokens(params: TokenUsageRangeInput): Promise<number> {
    const result = await this.prisma.orm.public.TokenUsageLedger.where({ userId: params.userId })
      .where((ledger) => and(ledger.date.gte(params.fromDate), ledger.date.lte(params.throughDate)))
      .aggregate((agg) => ({ sumTotalTokens: agg.sum('totalTokens') }));
    return result.sumTotalTokens ?? 0;
  }

  /** Tokens given back, summed over a date range. Shown beside the net figure of `sumTotalTokens`. */
  async sumRefundedTokens(params: TokenUsageRangeInput): Promise<number> {
    const result = await this.prisma.orm.public.TokenUsageLedger.where({ userId: params.userId })
      .where((ledger) => and(ledger.date.gte(params.fromDate), ledger.date.lte(params.throughDate)))
      .aggregate((agg) => ({ sumRefundedTokens: agg.sum('refundedTokens') }));
    return result.sumRefundedTokens ?? 0;
  }

  // Upsert the per-day ledger row, incrementing the running totals. A call that belongs to a file try (`charge`) is
  // kept in the same transaction, so what the ledger counted and what a refund can give back never differ.
  async addUsage(params: {
    userId: string;
    planId: string | null;
    date: string;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    charge?: { chargeId: string; dayKey: string; weekKey: string; monthKey: string };
  }): Promise<void> {
    const { charge, ...usage } = params;
    await this.prisma.transaction(async (tx) => {
      await this.upsertUsage(tx, usage);
      if (charge === undefined) return;
      await tx.orm.public.TokenCallCharge.create({
        ...charge,
        userId: params.userId,
        inputTokens: params.inputTokens,
        outputTokens: params.outputTokens,
        totalTokens: params.totalTokens,
        ledgerDate: params.date,
      });
    });
  }

  // Creates the day's row, or adds to it. The insert waits for a concurrent creator of the same
  // (user, date), then skips, and the atomic add below sees the committed row.
  private async upsertUsage(
    tx: PrismaSession,
    params: {
      userId: string;
      planId: string | null;
      date: string;
      inputTokens: number;
      outputTokens: number;
      totalTokens: number;
    },
  ): Promise<void> {
    const created = await tx.orm.public.TokenUsageLedger.createAndCount(
      [{ ...params, requestCount: 1 }],
      { onConflict: 'skip' },
    );
    if (created > 0) return;
    await tx.orm.public.TokenUsageLedger.where({
      userId: params.userId,
      date: params.date,
    }).updateAndCount((ledger, { fns }) => ({
      inputTokens: fns.add(ledger.inputTokens, params.inputTokens),
      outputTokens: fns.add(ledger.outputTokens, params.outputTokens),
      totalTokens: fns.add(ledger.totalTokens, params.totalTokens),
      requestCount: fns.add(ledger.requestCount, 1),
      planId: params.planId,
    }));
  }
}
