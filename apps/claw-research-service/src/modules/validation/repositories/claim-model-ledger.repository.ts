import { Injectable } from '@nestjs/common';

import {
  RESEARCH_LEDGER_TX_MAX_WAIT_MS,
  RESEARCH_LEDGER_TX_TIMEOUT_MS,
} from '../../../common/constants/research-run-budget.constants';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { Prisma, ResearchCostStatus } from '../../../generated/prisma';
import { COST_HOLD_TTL_MS } from '../../governance/constants/research-governance.constants';
import { utcDayStart, utcMonthStart } from '../../governance/utilities/spend-cost.utility';
import { CLAIM_MODEL_BUDGET_LOCK_KEY } from '../constants/claim-model.constants';
import { ClaimModelOutcome } from '../enums/claim-model-outcome.enum';
import type { ClaimModelHoldRequest, ClaimModelSpend } from '../types/claim-model.types';

/**
 * The model's cost on the run's row of the research cost ledger. The upper
 * estimate is held BEFORE a call, under the platform's daily lock and the user's
 * ledger lock, so parallel runs cannot pass either limit together; the real cost
 * is booked right after, and counts in `costMicroUsd` like any research spend.
 */
@Injectable()
export class ClaimModelLedgerRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Null when the amount is held; otherwise why the model may not be called. */
  async hold(request: ClaimModelHoldRequest): Promise<ClaimModelOutcome | null> {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${CLAIM_MODEL_BUDGET_LOCK_KEY}, 0))`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${request.userId}, 0))`;
        const row = await tx.researchCostEntry.findUnique({
          where: { ledgerKey: request.ledgerKey },
          select: { planSlug: true },
        });
        if (row === null) {
          return ClaimModelOutcome.NO_LEDGER;
        }
        const today = await this.platformToday(tx, request.now);
        if (today + request.worstCaseMicroUsd > request.dailyCapMicroUsd) {
          return ClaimModelOutcome.DAILY_LIMIT;
        }
        const budget = request.planBudgets.get(row.planSlug ?? '') ?? null;
        if (
          budget !== null &&
          (await this.userMonth(tx, request)) + request.worstCaseMicroUsd > budget
        ) {
          return ClaimModelOutcome.USER_BUDGET;
        }
        await tx.researchCostEntry.update({
          where: { ledgerKey: request.ledgerKey },
          data: { modelHeldMicroUsd: { increment: BigInt(request.worstCaseMicroUsd) } },
        });
        return null;
      },
      { maxWait: RESEARCH_LEDGER_TX_MAX_WAIT_MS, timeout: RESEARCH_LEDGER_TX_TIMEOUT_MS },
    );
  }

  async settle(ledgerKey: string, heldMicroUsd: number, spend: ClaimModelSpend): Promise<void> {
    await this.prisma.researchCostEntry.update({
      where: { ledgerKey },
      data: {
        modelCalls: { increment: spend.calls },
        modelInputTokens: { increment: spend.inputTokens },
        modelOutputTokens: { increment: spend.outputTokens },
        modelCostMicroUsd: { increment: BigInt(spend.costMicroUsd) },
        costMicroUsd: { increment: BigInt(spend.costMicroUsd) },
        modelHeldMicroUsd: { decrement: BigInt(heldMicroUsd) },
      },
    });
  }

  /** What every user's runs cost or hold for the model since the UTC day started. */
  private async platformToday(tx: Prisma.TransactionClient, now: Date): Promise<number> {
    const day = { startedAt: { gte: utcDayStart(now) } };
    const spent = await tx.researchCostEntry.aggregate({
      where: day,
      _sum: { modelCostMicroUsd: true },
    });
    const held = await tx.researchCostEntry.aggregate({
      where: { startedAt: { gte: this.holdsSince(now, utcDayStart(now)) } },
      _sum: { modelHeldMicroUsd: true },
    });
    return Number(spent._sum.modelCostMicroUsd ?? 0) + Number(held._sum.modelHeldMicroUsd ?? 0);
  }

  /** The user's research spend this month plus what its running runs still hold. */
  private async userMonth(
    tx: Prisma.TransactionClient,
    { userId, now }: ClaimModelHoldRequest,
  ): Promise<number> {
    const spent = await tx.researchCostEntry.aggregate({
      where: { userId, startedAt: { gte: utcMonthStart(now) } },
      _sum: { costMicroUsd: true },
    });
    const running = await tx.researchCostEntry.aggregate({
      where: {
        userId,
        status: ResearchCostStatus.RUNNING,
        startedAt: { gte: this.holdsSince(now, utcMonthStart(now)) },
      },
      _sum: { heldMicroUsd: true },
    });
    const model = await tx.researchCostEntry.aggregate({
      where: { userId, startedAt: { gte: this.holdsSince(now, utcMonthStart(now)) } },
      _sum: { modelHeldMicroUsd: true },
    });
    return (
      Number(spent._sum.costMicroUsd ?? 0) +
      Number(running._sum.heldMicroUsd ?? 0) +
      Number(model._sum.modelHeldMicroUsd ?? 0)
    );
  }

  /** A hold older than the hold lifetime belongs to a process that died. */
  private holdsSince(now: Date, periodStart: Date): Date {
    return new Date(Math.max(periodStart.getTime(), now.getTime() - COST_HOLD_TTL_MS));
  }
}
