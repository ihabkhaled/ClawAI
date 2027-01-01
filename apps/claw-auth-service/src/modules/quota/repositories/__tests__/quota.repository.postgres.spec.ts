import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import {
  later,
  ownEpoch,
  seedUser,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-factories.helper';
import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { WeightedUsagePeriodField } from '../../../../common/enums/weighted-usage-period-field.enum';
import { type WeightedFinalizeInput, type WeightedReservationInput } from '../../types/quota.types';
import { FeatureUsageRepository } from '../feature-usage.repository';
import { TokenLedgerRepository } from '../token-ledger.repository';
import { WeightedUsageRepository } from '../weighted-usage.repository';

const keys = { dayKey: '2026-12-10', weekKey: '2026-W50', monthKey: '2026-12' };

describe.skipIf(!specDatabaseUrl)('quota repositories on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let weighted: WeightedUsageRepository;
  let tokens: TokenLedgerRepository;
  let features: FeatureUsageRepository;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    close = database.close;
    weighted = new WeightedUsageRepository(prisma);
    tokens = new TokenLedgerRepository(prisma);
    features = new FeatureUsageRepository(prisma);
  });

  afterAll(async () => close());

  const reserve = (userId: string, over: Partial<WeightedReservationInput> = {}) =>
    weighted.createReservation({
      reservationId: randomUUID(),
      input: {
        userId,
        planId: null,
        requestId: randomUUID(),
        provider: 'P',
        model: 'm',
        workflow: null,
        estimatedWeightedTokens: 40,
        estimatedCostMicroUsd: 400n,
        chatsDelta: 0,
        messagesDelta: 0,
        concurrencyDelta: 0,
        billingPeriodKey: null,
        isPayg: true,
        creditGrantMicroUsd: 1n,
        creditPurchasedMicroUsd: 2n,
        ...over,
      },
      ...keys,
    });
  const finish = (reservationId: string): WeightedFinalizeInput => ({
    reservationId,
    rawInputTokens: 1,
    rawCachedTokens: 2,
    rawReasoningTokens: 3,
    rawOutputTokens: 4,
    toolCallCount: 5,
    actualWeightedTokens: 6,
    actualCostMicroUsd: 3_000_000_000n,
    mediaMarginBps: 10,
    chargedMicroUsd: 9n,
  });

  describe('WeightedUsageRepository', () => {
    it('settles or releases a hold exactly once', async () => {
      const userId = randomUUID();
      const held = await reserve(userId);
      const other = await reserve(userId);
      const ids = [held.reservationId, other.reservationId];

      expect((await weighted.findOpenPaygReservation(userId, held.requestId))?.reservationId).toBe(
        held.reservationId,
      );
      expect(await weighted.hasChargedPaygRequest(userId, held.requestId)).toBe(false);
      expect(await weighted.markFinalized(finish(held.reservationId))).toBe(1);
      expect(await weighted.markFinalized(finish(held.reservationId))).toBe(0);
      expect(await weighted.markReleased(held.reservationId)).toBe(0);
      expect(await weighted.hasChargedPaygRequest(userId, held.requestId)).toBe(true);
      expect(await weighted.countSettledHolds(userId, ids)).toBe(1);
      expect(await weighted.findByReservationId(held.reservationId)).toMatchObject({
        actualCostMicroUsd: 3_000_000_000n,
        chargedMicroUsd: 9n,
        rawCachedTokens: 2,
      });

      expect(await weighted.markReleased(other.reservationId)).toBe(1);
      const cost = {
        reservationId: other.reservationId,
        actualCostMicroUsd: 8n,
        mediaMarginBps: null,
        chargedMicroUsd: 7n,
      };
      expect(await weighted.recordLateSettleCost(cost)).toBe(1);
      expect(await weighted.recordLateSettleCost(cost)).toBe(0);
      expect(await weighted.hasChargedPaygRequest(userId, other.requestId)).toBe(true);
    });

    it('records settled usage and finalizes a row by id', async () => {
      const userId = randomUUID();
      const settled = await weighted.recordSettledUsage({
        userId,
        planId: null,
        provider: 'P',
        model: 'm',
        rawInputTokens: 1,
        rawOutputTokens: 2,
        weightedTokens: 3,
        actualCostMicroUsd: 4n,
        ...keys,
      });
      expect(settled).toMatchObject({ state: 'FINALIZED', actualCostMicroUsd: 4n });
      const held = await reserve(userId);
      expect((await weighted.finalize(finish(held.reservationId)))?.state).toBe('FINALIZED');
      await expect(weighted.finalize(finish('missing'))).rejects.toThrow('WeightedUsageRecord');
      expect(
        await weighted.sumWeightedTokens({
          userId,
          field: WeightedUsagePeriodField.DAY,
          periodKey: keys.dayKey,
        }),
      ).toBe(9);
      expect(
        await weighted.sumWeightedTokens({
          userId: 'nobody',
          field: WeightedUsagePeriodField.MONTH,
          periodKey: keys.monthKey,
        }),
      ).toBe(0);
      await weighted.deleteByReservationId(held.reservationId);
      expect(await weighted.findByReservationId(held.reservationId)).toBeNull();
    });

    it('keeps one platform cost per request and finds open holds', async () => {
      const userId = randomUUID();
      const requestId = randomUUID();
      const occurredAt = ownEpoch();
      const row = {
        userId,
        requestId,
        provider: 'P',
        model: 'm',
        surface: 's',
        costMicroUsd: 5n,
        occurredAt,
      };

      expect(await weighted.createPlatformCost(row)).toBe(true);
      expect(await weighted.createPlatformCost(row)).toBe(false);
      expect(await weighted.findPlatformCost(requestId)).toMatchObject({
        actualCostMicroUsd: 5n,
        createdAt: occurredAt,
      });
      const open = await reserve(userId, { isPayg: false });
      expect((await weighted.findOpenPlatformReservation(userId, open.requestId))?.id).toBe(
        open.id,
      );
      const stale = await reserve(userId);
      const expired = await weighted.findExpiredPaygReservations(
        later(new Date(), 60_000),
        100_000,
      );
      expect(expired.map((r) => r.id)).toContain(stale.id);
      expect(expired.map((r) => r.id)).not.toContain(open.id);
      const totals = await weighted.aggregateProviderCosts(new Date(0));
      expect(totals.find((t) => t.planId === null)?.costMicroUsd).toBeGreaterThanOrEqual(405n);
    });

    it('counts only the paid month of a paying user', async () => {
      const user = await seedUser(prisma);
      const plan = await prisma.orm.public.Plan.create({ name: user.id, slug: user.id });
      const now = new Date('2026-12-20T00:00:00.000Z');
      await prisma.orm.public.UserPlanAssignment.create({
        userId: user.id,
        planId: plan.id,
        status: 'ACTIVE',
        grantType: 'PAID_SUBSCRIPTION',
        paidPeriodAnchorAt: new Date('2026-12-05T00:00:00.000Z'),
        entitlementValidUntil: new Date('2027-01-05T00:00:00.000Z'),
      });
      const add = (createdAt: Date, cost: bigint) =>
        weighted.createPlatformCost({
          userId: user.id,
          requestId: randomUUID(),
          provider: 'P',
          model: 'm',
          surface: 's',
          costMicroUsd: cost,
          occurredAt: createdAt,
        });
      await add(new Date('2026-12-04T00:00:00.000Z'), 100n);
      await add(new Date('2026-12-06T00:00:00.000Z'), 7n);

      expect(await weighted.sumPlatformCostMicroUsd(user.id, now)).toBe(7n);
    });
  });

  describe('TokenLedgerRepository', () => {
    it('adds usage per day, keeps the charge and sums a range', async () => {
      const userId = randomUUID();
      const usage = { userId, planId: null, inputTokens: 1, outputTokens: 2, totalTokens: 3 };
      const charge = { chargeId: randomUUID(), ...keys };

      await tokens.addUsage({ ...usage, date: '2026-12-01', charge });
      await tokens.addUsage({ ...usage, planId: 'p', date: '2026-12-01' });
      await tokens.addUsage({ ...usage, date: '2026-12-03' });

      expect(await tokens.findForDay(userId, '2026-12-01')).toMatchObject({
        totalTokens: 6,
        requestCount: 2,
        planId: 'p',
      });
      expect(await tokens.findForDay(userId, '2026-12-02')).toBeNull();
      const range = { userId, fromDate: '2026-12-01', throughDate: '2026-12-02' };
      expect(await tokens.sumUsageBreakdown(range)).toEqual({
        inputTokens: 2,
        outputTokens: 4,
        totalTokens: 6,
        requestCount: 2,
        refundedTokens: 0,
      });
      expect(await tokens.sumTotalTokens({ ...range, throughDate: '2026-12-31' })).toBe(9);
      expect(await tokens.sumRefundedTokens(range)).toBe(0);
      const none = { ...range, userId: 'nobody' };
      expect(await tokens.sumTotalTokens(none)).toBe(0);
      expect((await tokens.sumUsageBreakdown(none)).totalTokens).toBe(0);
      const kept = await prisma.orm.public.TokenCallCharge.where({ userId }).all();
      expect(kept).toHaveLength(1);
      expect(kept[0]).toMatchObject({ chargeId: charge.chargeId, ledgerDate: '2026-12-01' });
    });
  });

  describe('FeatureUsageRepository', () => {
    const base = (userId: string, requestId: string = randomUUID()) => ({
      userId,
      planId: null,
      feature: 'FILE_GENERATION' as const,
      window: 'DAY' as const,
      periodKey: '2026-12-10',
      requestId,
    });

    it('reserves once per request and settles it once', async () => {
      const userId = randomUUID();
      const input = base(userId);
      const held = await features.reserve(input);

      expect((await features.reserve(input)).id).toBe(held.id);
      expect((await features.findByRequest(input))?.id).toBe(held.id);
      expect((await features.findById(held.id))?.state).toBe('RESERVED');
      expect(await features.countActive(input)).toBe(1);
      expect(await features.countWhere({ userId, feature: input.feature })).toBe(1);
      expect(
        await features.countWhere({ userId, feature: input.feature, planId: { not: null } }),
      ).toBe(0);
      expect(await features.consume(held.id)).toBe(true);
      expect(await features.consume(held.id)).toBe(false);
      expect(await features.release(held.id)).toBe(false);
    });

    it('frees abandoned holds and counts failures', async () => {
      const userId = randomUUID();
      const lease = { owner: 'me', expiresAt: new Date(Date.now() + 60_000) };
      const leased = await features.reserveWithinCaps({ ...base(userId), lease }, []);
      if (!leased.held) throw new Error('not held');
      const plain = await features.reserve(base(userId));
      const since = new Date(Date.now() - 60_000);

      expect(await features.renewLease(leased.record.id, { ...lease, owner: 'x' })).toBe(false);
      expect(await features.renewLease(leased.record.id, lease)).toBe(true);
      expect(
        await features.releaseReservedBefore({
          userId,
          feature: 'FILE_GENERATION',
          reservedBefore: new Date(Date.now() + 60_000),
        }),
      ).toBe(1);
      expect((await features.findById(plain.id))?.releaseCode).not.toBeNull();
      const counted = { userId, features: ['FILE_GENERATION' as const], since };
      expect(await features.countReleasedSince(counted)).toBe(1);
      expect(await features.release(leased.record.id, { leaseOwner: 'x' })).toBe(false);
      expect(await features.release(leased.record.id, { leaseOwner: 'me' })).toBe(true);
    });

    it('limits refund places per turn and lists the refunds still owed', async () => {
      const userId = randomUUID();
      const message = randomUUID();
      const slot = async (turn: string, index: number) => {
        const record = await features.reserve(base(userId, `file:${turn}:${String(index)}:0`));
        await features.release(record.id, { code: 'SCAN_REFUSED' });
        return record.id;
      };
      const a = await slot(message, 0);
      const b = await slot(message, 1);
      const c = await slot(randomUUID(), 0);
      const since = new Date(Date.now() - 60_000);
      const claim = (ids: string[]) =>
        features.claimTryRefundPlace({ userId, ids, since, limit: 1 });

      expect(
        await features.findTurnHolds(userId, { userMessageId: message, regenerateCounter: 0 }),
      ).toHaveLength(2);
      expect(await claim([a, b])).toBe('claimed');
      expect(await claim([a, b])).toBe('known');
      expect(await claim([c])).toBe('over');
      await features.countTryRefundAttempt([a]);
      const pending = async (maxAttempts: number) =>
        (
          await features.findPendingTryRefunds({
            releasedBefore: new Date(Date.now() + 60_000),
            maxAttempts,
            limit: 100_000,
          })
        )
          .filter((row) => row.userId === userId)
          .map((row) => row.id);
      expect((await pending(5)).sort()).toEqual([a, b, c].sort());
      expect((await pending(1)).sort()).toEqual([b, c].sort());
      await features.setTryRefundState([a, b, c], 'DONE' as never);
      expect(await pending(5)).toEqual([]);
    });
  });
});
