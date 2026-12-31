import { SubscriptionStatus } from '@claw/shared-types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  customerRow,
  subscriptionRow,
  uid,
} from '../../../../infrastructure/database/prisma/__tests__/support/money-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { ScheduledPlanChangeReason } from '../../enums/scheduled-plan-change-reason.enum';
import { SubscriptionRepository } from '../subscription.repository';

const at = (day: number): Date => new Date(Date.UTC(1971, 0, day));
const NOW = new Date(Date.UTC(1972, 0, 1));

describe.skipIf(!specDatabaseUrl)('SubscriptionRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let repository: SubscriptionRepository;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new SubscriptionRepository(prisma);
  });

  afterAll(async () => close());

  it('derives the active key, finds by user and lookup hash, and refuses a second active one', async () => {
    const userId = uid('user');
    const hash = uid('hash');
    const data = {
      userId,
      billingCustomerId: await customerRow(prisma, userId),
      planId: 'plan-pro',
      planSlug: 'pro',
      planPriceVersionId: 'ppv-1',
      gateway: 'PAYPAL',
      status: SubscriptionStatus.ACTIVE,
      billingInterval: 'MONTHLY',
      currency: 'USD',
      amountMinor: 1999,
      currentPeriodStart: at(1),
      currentPeriodEnd: at(2),
      // After the sweeps' clock below, so this active row is never one of theirs.
      entitlementValidUntil: at(1000),
      gatewaySubscriptionLookupHash: hash,
    };

    const created = await repository.create(data);

    expect(created).toMatchObject({ uniqueActiveKey: userId, version: 0, currentPeriodEnd: at(2) });
    expect((await repository.findById(created.id))?.id).toBe(created.id);
    expect((await repository.findActiveByUserId(userId))?.id).toBe(created.id);
    expect(await repository.findActiveByUserId(uid('user'))).toBeNull();
    expect((await repository.findAllByUserId(userId)).map((row) => row.id)).toEqual([created.id]);
    expect((await repository.findByGatewayLookupHash('PAYPAL', hash))?.id).toBe(created.id);
    await expect(
      repository.create({ ...data, gatewaySubscriptionLookupHash: null }),
    ).rejects.toThrow('duplicate key');
  });

  it('changes status only from the version the caller read', async () => {
    const row = await subscriptionRow(prisma);
    const change = {
      id: row.id,
      userId: row.userId,
      status: SubscriptionStatus.CANCELLED,
      expectedVersion: 0,
      data: { cancelledAt: at(3), cancelAtPeriodEnd: true, entitlementValidUntil: at(4) },
    };

    const changed = await repository.updateStatusIfVersionMatches(change);

    expect(changed).toMatchObject({
      status: SubscriptionStatus.CANCELLED,
      version: 1,
      uniqueActiveKey: null,
      cancelledAt: at(3),
      entitlementValidUntil: at(4),
    });
    expect(changed?.updatedAt.getTime()).toBeGreaterThanOrEqual(row.updatedAt.getTime());
    expect(await repository.updateStatusIfVersionMatches(change)).toBeNull();
  });

  it('schedules a plan retirement once', async () => {
    const row = await subscriptionRow(prisma);
    const input = {
      subscriptionId: row.id,
      expectedVersion: 0,
      replacementPlanId: 'plan-new',
      replacementPlanSlug: 'new',
      replacementPlanPriceVersionId: 'ppv-new',
      replacementAmountMinor: 2999,
      billingInterval: 'MONTHLY',
      effectiveAt: at(20),
      reason: ScheduledPlanChangeReason.PLAN_RETIREMENT,
    };

    expect(await repository.schedulePlanRetirementIfUnchanged(input)).toBe(true);
    expect(await repository.schedulePlanRetirementIfUnchanged(input)).toBe(false);
    expect(await repository.findById(row.id)).toMatchObject({
      scheduledAmountMinor: 2999,
      scheduledChangeReason: ScheduledPlanChangeReason.PLAN_RETIREMENT,
      scheduledEffectiveAt: at(20),
      version: 1,
    });
  });

  it('finds the due sweeps oldest first and only the rows they mean', async () => {
    const mine = async (overrides: Parameters<typeof subscriptionRow>[1]): Promise<string> =>
      (await subscriptionRow(prisma, overrides)).id;
    const pastDue = { status: SubscriptionStatus.PAST_DUE };
    const graceLate = await mine({ ...pastDue, gracePeriodEndsAt: at(3) });
    const graceEarly = await mine({ ...pastDue, gracePeriodEndsAt: at(2) });
    await mine({ ...pastDue, gracePeriodEndsAt: null });
    await mine({ gracePeriodEndsAt: at(2) });
    const userId = uid('user');
    const scheduled = await mine({ userId, uniqueActiveKey: userId, scheduledEffectiveAt: at(2) });
    await mine({ scheduledEffectiveAt: at(2) });
    const lapsedUser = uid('user');
    const lapsed = await mine({
      userId: lapsedUser,
      uniqueActiveKey: lapsedUser,
      entitlementValidUntil: at(5),
    });
    await mine({ entitlementValidUntil: at(5) });

    const ids = async (found: Promise<{ id: string }[]>): Promise<string[]> =>
      (await found).map((row) => row.id);
    expect(await ids(repository.findGraceExpired(NOW, 10))).toEqual([graceEarly, graceLate]);
    expect(await repository.countGraceExpired(NOW)).toBe(2);
    expect(await ids(repository.findDueScheduledChanges(NOW, 10))).toEqual([scheduled]);
    expect(await repository.countDueScheduledChanges(NOW)).toBe(1);
    expect(await ids(repository.findLapsedEntitlements(NOW, 10))).toEqual([lapsed]);
    expect(await repository.countLapsedEntitlements(NOW)).toBe(1);
  });

  it('lists provider bound running subscriptions and counts by status', async () => {
    const before = await repository.countProviderBoundNonTerminal();
    const bound = await subscriptionRow(prisma, {
      encryptedGatewaySubscriptionId: 'cipher',
      updatedAt: at(1),
    });
    const ended = await subscriptionRow(prisma, {
      encryptedGatewaySubscriptionId: 'cipher',
      status: SubscriptionStatus.EXPIRED,
      updatedAt: at(1),
    });
    const status = uid('status') as SubscriptionStatus;
    await subscriptionRow(prisma, { status });

    const ids = (await repository.findProviderBoundNonTerminal(100)).map((row) => row.id);
    expect(ids).toContain(bound.id);
    expect(ids).not.toContain(ended.id);
    expect(await repository.countProviderBoundNonTerminal()).toBeGreaterThan(before);
    expect(await repository.countByStatus(status)).toBe(1);
  });
});
