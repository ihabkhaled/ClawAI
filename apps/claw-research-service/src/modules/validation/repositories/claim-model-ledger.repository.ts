import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { RESEARCH_LEDGER_TX_TIMEOUT_MS } from '../../../common/constants/research-run-budget.constants';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { ResearchCostStatus } from '../../../generated/prisma';
import type { PrismaSession } from '../../../generated/prisma/client';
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
    return this.prisma.transaction(
      async (tx) => {
        await tx.execute(
          tx.raw
            .sql`SELECT pg_advisory_xact_lock(hashtextextended(${CLAIM_MODEL_BUDGET_LOCK_KEY}, 0))`
            .affectedCount()
            .build(),
        );
        await tx.execute(
          tx.raw.sql`SELECT pg_advisory_xact_lock(hashtextextended(${request.userId}, 0))`
            .affectedCount()
            .build(),
        );
        const row = await tx.orm.public.ResearchCostEntry.where({ ledgerKey: request.ledgerKey })
          .select('planSlug')
          .first();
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
        requireRow(
          await tx.orm.public.ResearchCostEntry.where({ ledgerKey: request.ledgerKey }).updateFirst(
            (entry, { fns }) => ({
              modelHeldMicroUsd:
                fns.raw`${entry.modelHeldMicroUsd} + ${BigInt(request.worstCaseMicroUsd)}`.returns(
                  'pg/int8@1',
                ),
            }),
          ),
          'ResearchCostEntry',
        );
        return null;
      },
      { timeout: RESEARCH_LEDGER_TX_TIMEOUT_MS },
    );
  }

  async settle(ledgerKey: string, heldMicroUsd: number, spend: ClaimModelSpend): Promise<void> {
    requireRow(
      await this.prisma.orm.public.ResearchCostEntry.where({ ledgerKey }).updateFirst(
        (entry, { fns }) => ({
          modelCalls: fns.raw`${entry.modelCalls} + ${spend.calls}`.returns('pg/int4@1'),
          modelInputTokens: fns.raw`${entry.modelInputTokens} + ${spend.inputTokens}`.returns(
            'pg/int4@1',
          ),
          modelOutputTokens: fns.raw`${entry.modelOutputTokens} + ${spend.outputTokens}`.returns(
            'pg/int4@1',
          ),
          modelCostMicroUsd:
            fns.raw`${entry.modelCostMicroUsd} + ${BigInt(spend.costMicroUsd)}`.returns(
              'pg/int8@1',
            ),
          costMicroUsd: fns.raw`${entry.costMicroUsd} + ${BigInt(spend.costMicroUsd)}`.returns(
            'pg/int8@1',
          ),
          modelHeldMicroUsd: fns.raw`${entry.modelHeldMicroUsd} - ${BigInt(heldMicroUsd)}`.returns(
            'pg/int8@1',
          ),
        }),
      ),
      'ResearchCostEntry',
    );
  }

  /** What every user's runs cost or hold for the model since the UTC day started. */
  private async platformToday(tx: PrismaSession, now: Date): Promise<number> {
    const spent = await tx.orm.public.ResearchCostEntry.where((entry) =>
      entry.startedAt.gte(utcDayStart(now)),
    ).aggregate((agg) => ({ sumModelCostMicroUsd: agg.sum('modelCostMicroUsd') }));
    const held = await tx.orm.public.ResearchCostEntry.where((entry) =>
      entry.startedAt.gte(this.holdsSince(now, utcDayStart(now))),
    ).aggregate((agg) => ({ sumModelHeldMicroUsd: agg.sum('modelHeldMicroUsd') }));
    return Number(spent.sumModelCostMicroUsd ?? 0) + Number(held.sumModelHeldMicroUsd ?? 0);
  }

  /** The user's research spend this month plus what its running runs still hold. */
  private async userMonth(
    tx: PrismaSession,
    { userId, now }: ClaimModelHoldRequest,
  ): Promise<number> {
    const spent = await tx.orm.public.ResearchCostEntry.where({ userId })
      .where((entry) => entry.startedAt.gte(utcMonthStart(now)))
      .aggregate((agg) => ({ sumCostMicroUsd: agg.sum('costMicroUsd') }));
    const running = await tx.orm.public.ResearchCostEntry.where({
      userId,
      status: ResearchCostStatus.RUNNING,
    })
      .where((entry) => entry.startedAt.gte(this.holdsSince(now, utcMonthStart(now))))
      .aggregate((agg) => ({ sumHeldMicroUsd: agg.sum('heldMicroUsd') }));
    const model = await tx.orm.public.ResearchCostEntry.where({ userId })
      .where((entry) => entry.startedAt.gte(this.holdsSince(now, utcMonthStart(now))))
      .aggregate((agg) => ({ sumModelHeldMicroUsd: agg.sum('modelHeldMicroUsd') }));
    return (
      Number(spent.sumCostMicroUsd ?? 0) +
      Number(running.sumHeldMicroUsd ?? 0) +
      Number(model.sumModelHeldMicroUsd ?? 0)
    );
  }

  /** A hold older than the hold lifetime belongs to a process that died. */
  private holdsSince(now: Date, periodStart: Date): Date {
    return new Date(Math.max(periodStart.getTime(), now.getTime() - COST_HOLD_TTL_MS));
  }
}
