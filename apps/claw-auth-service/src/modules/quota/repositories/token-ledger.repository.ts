import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type Prisma, type TokenUsageLedger } from '../../../generated/prisma';
import { type TokenUsageBreakdown, type TokenUsageRangeInput } from '../types/quota.types';

@Injectable()
export class TokenLedgerRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findForDay(userId: string, date: string): Promise<TokenUsageLedger | null> {
    return this.prisma.tokenUsageLedger.findUnique({ where: { userId_date: { userId, date } } });
  }

  // The operator-facing sibling of sumTotalTokens: same indexed range scan,
  // every column instead of one. Kept separate rather than widening
  // sumTotalTokens because that one sits on the quota hot path, where three
  // extra SUMs buy nothing.
  async sumUsageBreakdown(params: TokenUsageRangeInput): Promise<TokenUsageBreakdown> {
    const result = await this.prisma.tokenUsageLedger.aggregate({
      _sum: {
        inputTokens: true,
        outputTokens: true,
        totalTokens: true,
        requestCount: true,
        refundedTokens: true,
      },
      where: {
        userId: params.userId,
        date: { gte: params.fromDate, lte: params.throughDate },
      },
    });
    return {
      inputTokens: result._sum.inputTokens ?? 0,
      outputTokens: result._sum.outputTokens ?? 0,
      totalTokens: result._sum.totalTokens ?? 0,
      requestCount: result._sum.requestCount ?? 0,
      refundedTokens: result._sum.refundedTokens ?? 0,
    };
  }

  async sumTotalTokens(params: TokenUsageRangeInput): Promise<number> {
    const result = await this.prisma.tokenUsageLedger.aggregate({
      _sum: { totalTokens: true },
      where: {
        userId: params.userId,
        date: { gte: params.fromDate, lte: params.throughDate },
      },
    });
    return result._sum.totalTokens ?? 0;
  }

  /** Tokens given back, summed over a date range. Shown beside the net figure of `sumTotalTokens`. */
  async sumRefundedTokens(params: TokenUsageRangeInput): Promise<number> {
    const result = await this.prisma.tokenUsageLedger.aggregate({
      _sum: { refundedTokens: true },
      where: {
        userId: params.userId,
        date: { gte: params.fromDate, lte: params.throughDate },
      },
    });
    return result._sum.refundedTokens ?? 0;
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
    const upsert = this.upsertUsage(usage);
    if (charge === undefined) {
      await upsert;
      return;
    }
    await this.prisma.$transaction([
      upsert,
      this.prisma.tokenCallCharge.create({
        data: {
          ...charge,
          userId: params.userId,
          inputTokens: params.inputTokens,
          outputTokens: params.outputTokens,
          totalTokens: params.totalTokens,
          ledgerDate: params.date,
        },
      }),
    ]);
  }

  private upsertUsage(params: {
    userId: string;
    planId: string | null;
    date: string;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  }): Prisma.PrismaPromise<TokenUsageLedger> {
    return this.prisma.tokenUsageLedger.upsert({
      where: { userId_date: { userId: params.userId, date: params.date } },
      update: {
        inputTokens: { increment: params.inputTokens },
        outputTokens: { increment: params.outputTokens },
        totalTokens: { increment: params.totalTokens },
        requestCount: { increment: 1 },
        planId: params.planId,
      },
      create: {
        userId: params.userId,
        planId: params.planId,
        date: params.date,
        inputTokens: params.inputTokens,
        outputTokens: params.outputTokens,
        totalTokens: params.totalTokens,
        requestCount: 1,
      },
    });
  }
}
