import { EventPattern, PaymentTransactionType, SubscriptionStatus } from '@claw/shared-types';
import { Logger } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { specDatabaseUrl } from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import {
  buildRealWorld,
  insertSubscription,
  must,
  newUser,
  type RealWorld,
} from '../../../checkout/services/__tests__/support/real-database.harness';
import { outboxEventsOfUser } from '../../../outbox/utilities/outbox-events-of-user.utility';
import { type ReverseSubscriptionInput } from '../../types/subscription-lifecycle.types';

describe.skipIf(!specDatabaseUrl)('SubscriptionLifecycleService on PostgreSQL', () => {
  let world: RealWorld;

  beforeAll(async () => {
    for (const level of ['debug', 'log', 'warn', 'error'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
    }
    world = await buildRealWorld(specDatabaseUrl ?? '');
  });

  afterAll(async () => world.prisma.close());

  const patternsOf = async (userId: string): Promise<string[]> =>
    (await outboxEventsOfUser(world.prisma.orm, userId).all()).map((event) => event.pattern);

  const read = (id: string): ReturnType<RealWorld['subscriptions']['findById']> =>
    world.subscriptions.findById(id);

  const reversal = (userId: string, subscriptionId: string): ReverseSubscriptionInput => ({
    subscriptionId,
    userId,
    gateway: 'PAYPAL',
    type: PaymentTransactionType.REFUND,
    amountMinor: 4999,
    currency: 'USD',
    providerAmountMinor: 4999,
    providerCurrency: 'USD',
    providerTransactionId: `rev-${subscriptionId}`,
    idempotencyKey: `rev-${subscriptionId}`,
    reversesTransactionId: null,
    invoiceId: null,
    status: SubscriptionStatus.REFUNDED,
    pattern: EventPattern.BILLING_SUBSCRIPTION_CANCELLED,
    correlationId: 'corr',
  });

  it('books a reversal as negative money, revokes once and ignores a redelivery', async () => {
    const userId = newUser();
    const id = await insertSubscription(world, userId);

    expect(await world.lifecycle.reverseAndRevoke(reversal(userId, id))).toBe(true);
    expect(await world.lifecycle.reverseAndRevoke(reversal(userId, id))).toBe(false);

    expect(await read(id)).toMatchObject({
      status: SubscriptionStatus.REFUNDED,
      uniqueActiveKey: null,
      version: 1,
    });
    const rows = await world.prisma.orm.public.PaymentTransaction.where({ userId }).all();
    expect(rows).toMatchObject([{ amountMinor: -4999, providerAmountMinor: -4999 }]);
    expect(await patternsOf(userId)).toEqual([EventPattern.BILLING_SUBSCRIPTION_CANCELLED]);
  });

  it('keeps the newer plan when the refunded one was already replaced', async () => {
    const userId = newUser();
    const old = await insertSubscription(world, userId, {
      status: SubscriptionStatus.EXPIRED,
      uniqueActiveKey: null,
    });
    const current = await insertSubscription(world, userId);

    expect(await world.lifecycle.reverseAndRevoke(reversal(userId, old))).toBe(true);

    expect(await patternsOf(userId)).toEqual([]);
    expect((await read(current))?.status).toBe(SubscriptionStatus.ACTIVE);
  });

  it('opens grace only on a running subscription and revokes on demand', async () => {
    const userId = newUser();
    const id = await insertSubscription(world, userId);

    await world.lifecycle.markPastDue(id, userId, 'corr');
    const pastDue = await must(world.prisma.orm.public.Subscription.where({ id }).first());
    expect(pastDue).toMatchObject({
      status: SubscriptionStatus.PAST_DUE,
      uniqueActiveKey: userId,
      version: 1,
    });
    expect(pastDue.gracePeriodEndsAt?.getTime()).toBeGreaterThan(Date.now());

    await world.lifecycle.revokeEntitlement({
      subscriptionId: id,
      userId,
      status: SubscriptionStatus.EXPIRED,
      pattern: EventPattern.BILLING_SUBSCRIPTION_EXPIRED,
      correlationId: 'corr',
    });
    await world.lifecycle.markPastDue(id, userId, 'late');

    expect(await read(id)).toMatchObject({
      status: SubscriptionStatus.EXPIRED,
      uniqueActiveKey: null,
      version: 2,
    });
    expect((await patternsOf(userId)).sort()).toEqual(
      [
        EventPattern.BILLING_SUBSCRIPTION_EXPIRED,
        EventPattern.BILLING_SUBSCRIPTION_PAST_DUE,
      ].sort(),
    );
  });
});
