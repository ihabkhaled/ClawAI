// Grace is not paid time: a customer in grace may buy again. A REAL PostgreSQL, throwaway only.
import { vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { SubscriptionStatus } from '@claw/shared-types';

import {
  buildRealWorld,
  DAY_MS,
  insertSession,
  insertSubscription,
  must,
  newUser,
  payment,
  type RealWorld,
} from './support/real-database.harness';

const URL = process.env['PAYMENT_RACE_PG_URL'];

const inGrace = (status: SubscriptionStatus): Parameters<typeof insertSubscription>[2] => ({
  status,
  currentPeriodEnd: new Date(Date.now() - DAY_MS),
  gracePeriodEndsAt: status === SubscriptionStatus.PAST_DUE ? new Date(Date.now() + DAY_MS) : null,
  entitlementValidUntil: new Date(Date.now() + 2 * DAY_MS),
});

describe.skipIf(URL === undefined)('buying during grace on a real PostgreSQL', () => {
  let world: RealWorld;

  beforeAll(async () => {
    for (const level of ['debug', 'log', 'warn', 'error'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
    }
    world = await buildRealWorld(URL as string);
  }, 60_000);

  afterAll(async () => {
    await world.prisma.close();
  });

  const plans = async (userId: string): Promise<string[]> =>
    (
      await world.prisma.orm.public.Subscription.where({ userId })
        .orderBy((row) => row.createdAt.asc())
        .all()
    ).map((row) => `${row.planSlug}:${row.status}`);

  it.each([
    ['the same plan', 'max', SubscriptionStatus.PAST_DUE],
    ['a higher plan', 'ultra', SubscriptionStatus.PAST_DUE],
    ['a lower plan', 'pro', SubscriptionStatus.PAST_DUE],
    ['the same plan', 'max', SubscriptionStatus.ACTIVE],
  ])('grants %s (%s) bought from a %s row, from the payment on', async (_name, slug, status) => {
    const userId = newUser();
    await insertSubscription(world, userId, inGrace(status));
    const session = await insertSession(world, userId, { planSlug: slug });
    const before = Date.now();

    await world.activation.activate(payment(session.id, `cap-${session.id}`));

    await expect(plans(userId)).resolves.toEqual(['max:EXPIRED', `${slug}:ACTIVE`]);
    const bought = await must(
      world.prisma.orm.public.Subscription.where({ uniqueActiveKey: userId }).first(),
    );
    expect(bought.currentPeriodStart.getTime()).toBeGreaterThanOrEqual(before);
    await expect(
      world.prisma.orm.public.Refund.where({ userId })
        .aggregate((rows) => ({ total: rows.count() }))
        .then((found) => found.total),
    ).resolves.toBe(0);
  });

  it('keeps the refusal while a gateway subscription can still collect', async () => {
    const userId = newUser();
    await insertSubscription(world, userId, {
      ...inGrace(SubscriptionStatus.PAST_DUE),
      gatewaySubscriptionLookupHash: `hash-${userId}`,
    });
    const session = await insertSession(world, userId);

    await expect(
      world.activation.activate(payment(session.id, `cap-${session.id}`)),
    ).rejects.toMatchObject({ code: 'SUBSCRIPTION_ALREADY_ACTIVE' });
    await expect(plans(userId)).resolves.toEqual(['max:PAST_DUE']);
  });

  const payFor = (tab: { id: string }): Promise<string | null> =>
    world.activation.activate(payment(tab.id, `cap-${tab.id}`));

  it('gives one plan when two tabs pay at once during grace', async () => {
    for (let round = 0; round < 40; round += 1) {
      const userId = newUser();
      await insertSubscription(world, userId, inGrace(SubscriptionStatus.PAST_DUE));
      const tabs = [await insertSession(world, userId), await insertSession(world, userId)];

      const results = await Promise.allSettled(tabs.map(payFor));

      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      await expect(plans(userId)).resolves.toEqual(['max:EXPIRED', 'pro:ACTIVE']);
    }
  }, 120_000);
});
