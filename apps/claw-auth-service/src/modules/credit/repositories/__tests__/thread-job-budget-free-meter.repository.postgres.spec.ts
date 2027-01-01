import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { seedUser } from '../../../../infrastructure/database/prisma/__tests__/support/spec-factories.helper';
import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { FREE_ALLOWANCE_TOTAL_COUNTER_KEY } from '../../constants/credit-free-allowance.constants';
import { ThreadJobBudgetRepository } from '../../../entitlements/repositories/thread-job-budget.repository';
import { ThreadJobBudgetFreeMeterRepository } from '../thread-job-budget-free-meter.repository';

describe.skipIf(!specDatabaseUrl)('thread job budgets on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let budgets: ThreadJobBudgetRepository;
  let meter: ThreadJobBudgetFreeMeterRepository;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    close = database.close;
    budgets = new ThreadJobBudgetRepository(prisma);
    meter = new ThreadJobBudgetFreeMeterRepository(prisma);
  });

  afterAll(async () => close());

  const newBudget = async (featureReservationIds: string[] = []) => {
    const { id: userId } = await seedUser(prisma);
    return budgets.create({
      userId,
      requestId: randomUUID(),
      capMicroUsd: 1000n,
      featureReservationIds,
    });
  };
  const call = async (
    budgetId: string,
    userId: string,
    state: 'FINALIZED' | 'RESERVED',
    free = true,
  ) => {
    const reservationId = randomUUID();
    await budgets.reserveCall({
      budgetId,
      requestId: reservationId,
      creditReservationId: reservationId,
      amountMicroUsd: 100n,
    });
    await prisma.orm.public.WeightedUsageRecord.create({
      userId,
      reservationId,
      requestId: reservationId,
      provider: 'P',
      model: 'm',
      state,
      isFreeAllowance: free,
      estimatedCostMicroUsd: 90n,
      actualCostMicroUsd: state === 'FINALIZED' ? 30n : null,
      dayKey: '2026-12-10',
      weekKey: '2026-W50',
      monthKey: '2026-12',
    });
    return reservationId;
  };

  describe('ThreadJobBudgetRepository', () => {
    it('reserves, settles, releases and closes within the cap', async () => {
      const budget = await newBudget();
      const reserve = (requestId: string, creditReservationId: string | null = null) =>
        budgets.reserveCall({
          budgetId: budget.id,
          requestId,
          creditReservationId,
          amountMicroUsd: 400n,
        });

      expect((await budgets.findByRequest(budget.userId, budget.requestId))?.id).toBe(budget.id);
      await reserve('a', randomUUID());
      await reserve('b');
      expect((await reserve('c')).remainingMicroUsd).toBe(200n);
      expect(await budgets.settleCall(budget.id, 'a', 500n)).toBe(false);
      expect(await budgets.settleCall(budget.id, 'a', 150n)).toBe(true);
      expect(await budgets.settleCall(budget.id, 'a', 150n)).toBe(true);
      expect(await budgets.settleCall(budget.id, 'nope', 1n)).toBe(false);
      expect(await budgets.releaseCall(budget.id, 'b')).toBe(true);
      expect(await budgets.releaseCall(budget.id, 'b')).toBe(true);
      expect(await budgets.releaseCall(budget.id, 'a')).toBe(false);
      expect(await budgets.releaseCall(budget.id, 'nope')).toBe(false);
      expect(await budgets.get(budget.id)).toMatchObject({
        spentMicroUsd: 150n,
        reservedMicroUsd: 0n,
      });
      const hold = randomUUID();
      await reserve('d', hold);
      expect(await budgets.close(budget.id, 'FINALIZED')).toEqual({
        closed: true,
        releasedCreditReservationIds: [hold],
      });
      expect(await budgets.close(budget.id, 'FINALIZED')).toMatchObject({ closed: false });
      expect((await budgets.get(budget.id))?.reservedMicroUsd).toBe(0n);
    });

    it('charges a credit hold once, never above the hold nor below zero', async () => {
      const budget = await newBudget();
      const hold = randomUUID();
      await budgets.reserveCall({
        budgetId: budget.id,
        requestId: 'a',
        creditReservationId: hold,
        amountMicroUsd: 100n,
      });

      expect(await budgets.settleByCreditReservation(hold, 900n)).toBe(true);
      expect(await budgets.settleByCreditReservation(hold, 1n)).toBe(false);
      expect((await budgets.get(budget.id))?.spentMicroUsd).toBe(100n);
    });

    it('finds dead budgets and the feature holds they left behind', async () => {
      const { id: userId } = await seedUser(prisma);
      const record = await prisma.orm.public.FeatureUsageRecord.create({
        userId,
        feature: 'THREAD_GENERATION' as never,
        window: 'DAY',
        periodKey: 'p',
        requestId: randomUUID(),
      });
      const budget = await newBudget([record.id]);
      const soon = new Date(Date.now() + 60_000);
      const stale = async () => (await budgets.findStaleActive(soon, 100_000)).map((row) => row.id);

      expect(await stale()).toContain(budget.id);
      expect(await budgets.findStrandedFeatureReservationIds(soon, 100_000)).not.toContain(
        record.id,
      );
      await budgets.close(budget.id, 'RELEASED');
      expect(await stale()).not.toContain(budget.id);
      expect(await budgets.findStrandedFeatureReservationIds(soon, 100_000)).toContain(record.id);
    });
  });

  describe('ThreadJobBudgetFreeMeterRepository', () => {
    it('charges holds and finished calls, then gives the finished money back once', async () => {
      const budget = await newBudget();
      const { userId } = budget;
      await call(budget.id, userId, 'FINALIZED');
      await call(budget.id, userId, 'RESERVED');
      await call(budget.id, userId, 'FINALIZED', false);
      await prisma.orm.public.CreditFreeAllowanceUsage.create({
        userId,
        provider: FREE_ALLOWANCE_TOTAL_COUNTER_KEY,
        periodKey: '2026-12',
        spentMicroUsd: 100n,
      });
      const since = new Date(Date.now() - 60_000);

      expect(await meter.chargedMicroUsd(budget.id)).toBe(120n);
      expect(await meter.countRefundsSince(userId, since)).toBe(0);
      expect(await meter.refundFinishedCalls(budget.id)).toBe(30n);
      expect(await meter.refundFinishedCalls(budget.id)).toBe(0n);
      expect(await meter.countRefundsSince(userId, since)).toBe(1);
      expect(await meter.chargedMicroUsd(budget.id)).toBe(0n);
      const row = await prisma.orm.public.CreditFreeAllowanceUsage.where({ userId }).first();
      expect(row?.spentMicroUsd).toBe(70n);
    });
  });
});
