// Races and money paths over a REAL PostgreSQL, with the real migrations and their triggers. Runs only when
// PAYMENT_RACE_PG_URL names a THROWAWAY database with every payment migration applied (never prod or dev
// data). Run it on its own: other specs in a shared worker mock the client.
import { randomUUID } from 'node:crypto';
import { vi } from 'vitest';
import { BillingGateway, EventPattern, SubscriptionStatus } from '@claw/shared-types';
import { Logger } from '@nestjs/common';

import { paymentSettingsRegistry } from '../../../tunable-settings/settings/payment.settings';
import {
  buildRealWorld,
  captured,
  DAY_MS,
  insertSession,
  insertSubscription,
  insertTopupSession,
  must,
  newUser,
  payment,
  PRICE_MINOR,
  type RealWorld,
} from './support/real-database.harness';
import { outboxEventsOfUser } from '../../../outbox/utilities/outbox-events-of-user.utility';

const URL = process.env['PAYMENT_RACE_PG_URL'];
const ROUNDS = 40;

const captureEvent = (sessionId: string): string =>
  JSON.stringify({
    id: `evt-${randomUUID()}`,
    event_type: 'PAYMENT.CAPTURE.COMPLETED',
    resource: { custom_id: sessionId },
  });

const reversalEvent = (type: string, captureId: string): string =>
  JSON.stringify({
    id: `evt-${randomUUID()}`,
    event_type: type,
    resource: {
      id: `rev-${randomUUID()}`,
      amount: { value: '19.99', currency_code: 'USD' },
      links: [{ rel: 'up', href: `https://api.paypal.com/v2/payments/captures/${captureId}` }],
    },
  });

const HEADERS = {} as never;

describe.skipIf(URL === undefined)('money paths on a real PostgreSQL', () => {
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

  const stateOf = async (userId: string): Promise<Record<string, unknown>> => {
    const [subscriptions, sessions, refundRows] = await Promise.all([
      world.prisma.orm.public.Subscription.where({ userId }).all(),
      world.prisma.orm.public.CheckoutSession.where({ userId }).all(),
      world.prisma.orm.public.Refund.where({ userId }).all(),
    ]);
    return {
      subscriptions: subscriptions.map((row) => row.status).sort(),
      sessions: sessions.map((row) => row.status).sort(),
      refunds: refundRows.length,
    };
  };
  const PLAN_BOUGHT = { subscriptions: ['ACTIVE'], sessions: ['COMPLETED'], refunds: 0 };

  const browser = (userId: string, session: { id: string; orderId: string }): Promise<unknown> =>
    world.paypalReturn.completeSdk({
      userId,
      sessionId: session.id,
      providerOrderId: session.orderId,
    });

  const gatewaysAnswer = (): void => {
    world.paypal.captureOrder.mockImplementation(async (orderId: string) =>
      captured(`cap-${orderId}`),
    );
    world.paypal.getOrder.mockImplementation(async (orderId: string) => captured(`cap-${orderId}`));
  };

  const webhookFor = (sessionId: string) => (): Promise<unknown> =>
    world.paypalWebhook.handle(captureEvent(sessionId), HEADERS);

  describe('the browser return and the webhook for one payment', () => {
    it.each(['webhook first', 'browser first', 'together'])(
      'never refunds a bought plan: %s, repeated',
      async (order) => {
        const wrong: unknown[] = [];
        for (let round = 0; round < ROUNDS; round += 1) {
          const userId = newUser();
          const session = await insertSession(world, userId);
          gatewaysAnswer();
          const webhook = webhookFor(session.id);
          if (order === 'webhook first') {
            // The webhook finishes while the browser's capture call is still open.
            world.paypal.captureOrder.mockImplementationOnce(async (orderId: string) => {
              await webhook();
              return captured(`cap-${orderId}`);
            });
            await browser(userId, session).catch(() => undefined);
          } else if (order === 'browser first') {
            await browser(userId, session);
            await webhook();
          } else {
            await Promise.allSettled([browser(userId, session), webhook()]);
          }
          const state = await stateOf(userId);
          if (JSON.stringify(state) !== JSON.stringify(PLAN_BOUGHT)) {
            wrong.push(state);
          }
        }
        expect(wrong).toEqual([]);
      },
      120_000,
    );
  });

  describe('two activations', () => {
    it('of one session by a first-time buyer both succeed, repeated', async () => {
      let wrong = 0;
      for (let round = 0; round < ROUNDS; round += 1) {
        const session = await insertSession(world, newUser());
        const results = await Promise.allSettled([
          world.activation.activate(payment(session.id, `cap-${session.id}`)),
          world.activation.activate(payment(session.id, `cap-${session.id}`)),
        ]);
        wrong += results.filter((result) => result.status === 'rejected').length;
      }
      expect(wrong).toBe(0);
    }, 120_000);

    it('of two sessions of one user give one plan and record the other payment, repeated', async () => {
      const wrong: unknown[] = [];
      for (let round = 0; round < ROUNDS; round += 1) {
        const userId = newUser();
        const first = await insertSession(world, userId);
        const second = await insertSession(world, userId);
        const results = await Promise.allSettled([
          world.activation.activate(payment(first.id, `cap-${first.id}`)),
          world.activation.activate(payment(second.id, `cap-${second.id}`)),
        ]);
        const plans = await world.prisma.orm.public.Subscription.where({ userId })
          .aggregate((rows) => ({ total: rows.count() }))
          .then((found) => found.total);
        const refused = await world.prisma.orm.public.PaymentTransaction.where({
          userId,
          failureCode: 'SUBSCRIPTION_ALREADY_ACTIVE',
        })
          .aggregate((rows) => ({ total: rows.count() }))
          .then((found) => found.total);
        const won = results.filter((result) => result.status === 'fulfilled').length;
        if (plans !== 1 || refused !== 1 || won !== 1) {
          wrong.push({ plans, refused, won });
        }
      }
      expect(wrong).toEqual([]);
    }, 120_000);

    it('of one paid top-up never leave it FAILED, repeated', async () => {
      const wrong: unknown[] = [];
      gatewaysAnswer();
      for (let round = 0; round < ROUNDS; round += 1) {
        const userId = newUser();
        const session = await insertTopupSession(world, userId);
        await Promise.allSettled([
          browser(userId, session),
          world.paypalWebhook.handle(captureEvent(session.id), HEADERS),
        ]);
        const state = await stateOf(userId);
        const charges = await world.prisma.orm.public.PaymentTransaction.where({ userId })
          .aggregate((rows) => ({ total: rows.count() }))
          .then((found) => found.total);
        if (JSON.stringify(state['sessions']) !== '["COMPLETED"]' || charges !== 1) {
          wrong.push({ ...state, charges });
        }
      }
      expect(wrong).toEqual([]);
    }, 120_000);
  });

  describe('replacing a subscription whose paid period ended', () => {
    it('drops its scheduled downgrade, so the new plan is not downgraded', async () => {
      const userId = newUser();
      const oldId = await insertSubscription(world, userId, {
        scheduledPlanId: 'plan-starter',
        scheduledPlanSlug: 'starter',
        scheduledPlanPriceVersionId: 'ppv-starter',
        scheduledAmountMinor: 500,
        scheduledBillingInterval: 'MONTHLY',
        scheduledEffectiveAt: new Date(Date.now() - DAY_MS),
      });
      const staleRow = await must(
        world.prisma.orm.public.Subscription.where({ id: oldId }).first(),
      );
      const session = await insertSession(world, userId);

      await world.activation.activate(payment(session.id, `cap-${session.id}`));

      // The lifecycle run, both from a fresh query and from a row it read before the purchase.
      const due = await world.subscriptions.findDueScheduledChanges(new Date(), 500);
      expect(due.filter((row) => row.userId === userId)).toEqual([]);
      await expect(world.downgrades.applyDue(staleRow, new Date(), 'run')).resolves.toBe(false);
    });

    it('survives a concurrent write to the old row', async () => {
      const userId = newUser();
      const oldId = await insertSubscription(world, userId);
      const session = await insertSession(world, userId);
      let release = (): void => undefined;
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      let locked = (): void => undefined;
      const isLocked = new Promise<void>((resolve) => {
        locked = resolve;
      });
      // Another writer holds the row with a version bump that commits while the activation waits.
      const other = world.prisma.transaction(
        async (tx) => {
          await tx.orm.public.Subscription.where({ id: oldId }).updateAndCount((row, { fns }) => ({
            version: fns.add(row.version, 1),
          }));
          locked();
          await released;
        },
        { timeout: 20_000 },
      );
      await isLocked;
      const activating = world.activation.activate(payment(session.id, `cap-${session.id}`));
      setTimeout(release, 500);

      await expect(activating).resolves.toEqual(expect.any(String));
      await other;
    }, 30_000);

    it.each(['chargeback', 'full refund'])(
      'keeps the new plan when the old charge gets a %s',
      async (kind) => {
        const userId = newUser();
        const oldId = await insertSubscription(world, userId);
        const charge = await world.prisma.orm.public.PaymentTransaction.create({
          userId,
          subscriptionId: oldId,
          gateway: BillingGateway.PAYPAL,
          type: 'CHARGE',
          status: 'CAPTURED',
          amountMinor: PRICE_MINOR,
          currency: 'USD',
          providerTransactionId: `old-${userId}`,
          idempotencyKey: `old-${userId}`,
          capturedAt: new Date(),
        });
        const session = await insertSession(world, userId);
        await world.activation.activate(payment(session.id, `cap-${session.id}`));

        const type =
          kind === 'chargeback' ? 'PAYMENT.CAPTURE.REVERSED' : 'PAYMENT.CAPTURE.REFUNDED';
        await world.paypalWebhook.handle(
          reversalEvent(type, charge.providerTransactionId as string),
          HEADERS,
        );

        const { total: revocations } = await outboxEventsOfUser(world.prisma.orm, userId)
          .where((event) =>
            event.pattern.in([
              EventPattern.BILLING_PAYMENT_CHARGEBACK,
              EventPattern.BILLING_PAYMENT_REFUNDED,
            ]),
          )
          .aggregate((rows) => ({ total: rows.count() }));
        expect(revocations).toBe(0);
        const holder = await world.subscriptions.findActiveByUserId(userId);
        expect(holder?.status).toBe(SubscriptionStatus.ACTIVE);
        const old = await must(world.prisma.orm.public.Subscription.where({ id: oldId }).first());
        expect(old.status).toBe(kind === 'chargeback' ? 'CHARGEBACK' : 'REFUNDED');
      },
    );
  });

  describe('a refused capture', () => {
    const refusedCapture = async (): Promise<{ userId: string; captureId: string }> => {
      const userId = newUser();
      await insertSubscription(world, userId, {
        currentPeriodEnd: new Date(Date.now() + 10 * DAY_MS),
      });
      const session = await insertSession(world, userId);
      const captureId = `cap-${session.id}`;
      await world.activation.activate(payment(session.id, captureId)).catch(() => undefined);
      return { userId, captureId };
    };

    const compensate = async (userId: string, captureId: string): Promise<void> => {
      const row = await must(world.prisma.orm.public.PaymentTransaction.where({ userId }).first());
      await world.compensation.compensate({
        checkoutSessionId: row.checkoutSessionId as string,
        userId,
        gateway: BillingGateway.PAYPAL,
        providerTransactionId: captureId,
        providerOrderId: null,
        amountMinor: PRICE_MINOR,
        currency: 'USD',
        failureCode: 'PAYMENT_NOT_VERIFIED',
        reason: 'POST_CAPTURE_ACTIVATION_FAILURE',
      });
    };

    const listed = async (userId: string): Promise<unknown[]> =>
      (await world.refundQueries.listRefundableTransactions()).filter(
        (row) => row.userId === userId,
      );

    it.each(['PAYMENT.CAPTURE.REFUNDED', 'PAYMENT.CAPTURE.REVERSED'])(
      'has its pending refund completed by the gateway event %s',
      async (type) => {
        const { userId, captureId } = await refusedCapture();
        world.paypal.refundCapture.mockRejectedValueOnce(new Error('down'));
        await compensate(userId, captureId).catch(() => undefined);

        await world.paypalWebhook.handle(reversalEvent(type, captureId), HEADERS);

        const rows = await world.prisma.orm.public.Refund.where({ userId }).all();
        expect(rows.map((row) => row.status)).toEqual(['SUCCEEDED']);
      },
    );

    it('stays visible while pending, stops after the limit and then needs a person', async () => {
      const { userId, captureId } = await refusedCapture();
      world.paypal.refundCapture.mockRejectedValue(new Error('down'));
      await compensate(userId, captureId).catch(() => undefined);

      expect(await listed(userId)).toEqual([
        expect.objectContaining({ remainingAmountMinor: 0, automaticRefund: 'PENDING' }),
      ]);

      const limit = paymentSettingsRegistry.settings.automaticRefundMaxAttempts.default;
      const calls = world.paypal.refundCapture.mock.calls.length;
      for (let attempt = 0; attempt < limit + 3; attempt += 1) {
        const due = await world.refunds.listRetryableAutomaticCompensations(
          new Date(Date.now() + 365 * DAY_MS),
          500,
        );
        for (const prepared of due.filter((entry) => entry.refund.userId === userId)) {
          await world.compensation.retry(prepared).catch(() => undefined);
        }
      }

      expect(world.paypal.refundCapture.mock.calls.length - calls).toBe(limit - 1);
      await expect(world.prisma.orm.public.Refund.where({ userId }).all()).resolves.toEqual([
        expect.objectContaining({
          status: 'FAILED',
          failureCode: 'AUTOMATIC_REFUND_EXHAUSTED',
          nextAttemptAt: null,
        }),
      ]);
      expect(await listed(userId)).toEqual([
        expect.objectContaining({
          remainingAmountMinor: PRICE_MINOR,
          automaticRefund: 'NEEDS_ATTENTION',
        }),
      ]);
      // A later delivery for the same capture does not start the loop again.
      await compensate(userId, captureId);
      expect(world.paypal.refundCapture.mock.calls.length - calls).toBe(limit - 1);
      world.paypal.refundCapture.mockReset();
      world.paypal.refundCapture.mockImplementation(async () => ({
        refundId: `ref-${randomUUID()}`,
        status: 'COMPLETED',
      }));
    }, 60_000);
  });
});
