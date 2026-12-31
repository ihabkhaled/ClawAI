import { param } from '@prisma/orm-postgres/runtime';
import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';

import { FREE_ALLOWANCE_TOTAL_COUNTER_KEY } from '../constants/credit-free-allowance.constants';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type CreditFreeAllowanceCounterKey } from '../types/credit.types';

/**
 * The free-allowance counter (ADR-142): one row per (user, UTC month): provider is always the total key.
 *
 * The admission is ONE statement, `INSERT .. ON CONFLICT DO UPDATE .. WHERE
 * used_count < limit`. Postgres serialises concurrent conflicting upserts on the
 * unique index row, so two parallel requests cannot both take the last slot: the
 * loser's `WHERE` is evaluated against the winner's committed row and matches
 * nothing. A read-then-write here would be exactly the race this table exists to
 * prevent.
 */
@Injectable()
export class CreditFreeAllowanceRepository {
  private readonly logger = new Logger(CreditFreeAllowanceRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Takes one slot if the counter is below `limit` AND, when the plan has a meter, the month's
   * held-plus-used cost can still carry `holdMicroUsd` (ADR-162). True when the slot was taken.
   *
   * A limit below 1 never admits, and neither does a hold bigger than the whole budget: the
   * INSERT arm of the upsert has no `WHERE`, so both are refused here before the statement is sent.
   *
   * `countsSlot` false (a count-waived surface, ie a Thread call) keeps the limit check and the
   * held cost but leaves `used_count` alone: one Thread must not eat the month's other requests.
   */
  async tryConsume(
    key: CreditFreeAllowanceCounterKey,
    limit: number,
    holdMicroUsd: bigint,
    budgetMicroUsd: bigint | null,
    countsSlot = true,
  ): Promise<boolean> {
    const slot = countsSlot ? 1 : 0;
    if (limit < 1 || (budgetMicroUsd !== null && holdMicroUsd > budgetMicroUsd)) {
      return false;
    }
    this.logger.debug(`tryConsume: provider=${key.provider} period=${key.periodKey}`);
    const budget = param(budgetMicroUsd, { codecId: 'pg/int8@1' });
    const rows = await this.prisma.query(
      this.prisma.raw.sql`
      INSERT INTO credit_free_allowance_usage
        (id, user_id, provider, period_key, used_count, spent_micro_usd, created_at, updated_at)
      VALUES (${randomUUID()}, ${key.userId}, ${key.provider}, ${key.periodKey}, ${slot}::int, ${holdMicroUsd}::bigint, now(), now())
      ON CONFLICT (user_id, provider, period_key)
      DO UPDATE SET
        used_count = credit_free_allowance_usage.used_count + ${slot}::int,
        spent_micro_usd = credit_free_allowance_usage.spent_micro_usd + ${holdMicroUsd}::bigint,
        updated_at = now()
      WHERE credit_free_allowance_usage.used_count < ${limit}
        AND (${budget}::bigint IS NULL
          OR credit_free_allowance_usage.spent_micro_usd + ${holdMicroUsd}::bigint <= ${budget}::bigint)
      RETURNING used_count
    `
        .returnsRow({ used_count: 'pg/int4@1' })
        .build(),
    );
    return rows.length > 0;
  }

  /**
   * Gives one slot and its held cost back, never below zero. A missing row is a no-op.
   * `countsSlot` false gives only the cost back (the call never took a slot).
   */
  async giveBack(
    key: CreditFreeAllowanceCounterKey,
    holdMicroUsd: bigint,
    countsSlot = true,
  ): Promise<void> {
    const slot = countsSlot ? 1 : 0;
    this.logger.debug(`giveBack: provider=${key.provider} period=${key.periodKey}`);
    await this.prisma.execute(
      this.prisma.raw.sql`
      UPDATE credit_free_allowance_usage
      SET used_count = GREATEST(used_count - ${slot}::int, 0),
          spent_micro_usd = GREATEST(spent_micro_usd - ${holdMicroUsd}::bigint, 0),
          updated_at = now()
      WHERE user_id = ${key.userId}
        AND provider = ${key.provider}
        AND period_key = ${key.periodKey}
    `
        .affectedCount()
        .build(),
    );
  }

  /**
   * Replaces the cost a finished call held with what it really cost: `deltaMicroUsd` is actual
   * minus held, so a cheap call frees budget for the next one. Never below zero.
   */
  async adjustSpend(key: CreditFreeAllowanceCounterKey, deltaMicroUsd: bigint): Promise<void> {
    await this.prisma.execute(
      this.prisma.raw.sql`
      UPDATE credit_free_allowance_usage
      SET spent_micro_usd = GREATEST(spent_micro_usd + ${deltaMicroUsd}::bigint, 0),
          updated_at = now()
      WHERE user_id = ${key.userId}
        AND provider = ${key.provider}
        AND period_key = ${key.periodKey}
    `
        .affectedCount()
        .build(),
    );
  }

  /** The user's total for one month (the single `*` counter): requests and cost, zero when no row exists. */
  async findTotals(
    userId: string,
    periodKey: string,
  ): Promise<{ usedCount: number; spentMicroUsd: bigint }> {
    const row = await this.prisma.orm.public.CreditFreeAllowanceUsage.where({
      userId,
      provider: FREE_ALLOWANCE_TOTAL_COUNTER_KEY,
      periodKey,
    })
      .select('usedCount', 'spentMicroUsd')
      .first();
    return { usedCount: row?.usedCount ?? 0, spentMicroUsd: row?.spentMicroUsd ?? 0n };
  }
}
