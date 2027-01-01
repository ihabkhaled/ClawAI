// A gateway answer that never arrives, over a REAL PostgreSQL. Gateways are mocks.
// Switched on like refund-races.postgres.spec.ts: PAYMENT_RACE_PG_URL, a THROWAWAY database only.
import { randomUUID } from 'node:crypto';
import { vi } from 'vitest';
import { HttpStatus, Logger } from '@nestjs/common';
import { BillingErrorCode, BillingGateway, SubscriptionStatus } from '@claw/shared-types';

import { BillingException } from '../../../../common/errors';
import {
  buildRealWorld,
  DAY_MS,
  insertSession,
  insertSubscription,
  must,
  newUser,
  payment,
  PRICE_MINOR,
  type RealWorld,
} from '../../../checkout/services/__tests__/support/real-database.harness';

const URL = process.env['PAYMENT_RACE_PG_URL'];

const refused = (): BillingException =>
  new BillingException(BillingErrorCode.PAYMENT_NOT_VERIFIED, HttpStatus.BAD_REQUEST, {
    gatewayRefused: true,
  });

describe.skipIf(URL === undefined)('a lost gateway answer', () => {
  let world: RealWorld;

  beforeAll(async () => {
    for (const level of ['debug', 'log', 'warn', 'error'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
    }
    world = await buildRealWorld(URL as string);
  }, 60_000);

  afterAll(async () => world.prisma.close());

  beforeEach(() => {
    world.paypal.refundCapture.mockReset().mockImplementation(async () => ({
      refundId: `rf-${randomUUID()}`,
      status: 'COMPLETED',
    }));
    world.paymob.refund
      .mockReset()
      .mockImplementation(async () => ({ refundId: `rf-${randomUUID()}` }));
  });

  const bought = async (gateway = BillingGateway.PAYPAL): Promise<string> => {
    const userId = newUser();
    const session = await insertSession(world, userId, { gateway });
    await world.activation.activate(payment(session.id, `cap-${session.id}`));
    const row = await must(world.prisma.orm.public.PaymentTransaction.where({ userId }).first());
    return row.id;
  };

  // A Paymob capture that bought nothing, compensated automatically.
  const refusedPaymob = async (): Promise<{ userId: string; sessionId: string }> => {
    const userId = newUser();
    await insertSubscription(world, userId, {
      currentPeriodEnd: new Date(Date.now() + 10 * DAY_MS),
    });
    const session = await insertSession(world, userId, { gateway: BillingGateway.PAYMOB });
    await world.activation
      .activate(payment(session.id, `cap-${session.id}`))
      .catch(() => undefined);
    return { userId, sessionId: session.id };
  };

  const compensatePaymob = (userId: string, sessionId: string): Promise<void> =>
    world.compensation.compensate({
      checkoutSessionId: sessionId,
      userId,
      gateway: BillingGateway.PAYMOB,
      providerTransactionId: `cap-${sessionId}`,
      providerOrderId: null,
      amountMinor: PRICE_MINOR,
      currency: 'USD',
      failureCode: 'PAYMENT_NOT_VERIFIED',
      reason: 'POST_CAPTURE_ACTIVATION_FAILURE',
    });

  const hand = (
    chargeId: string,
    amountMinor = 500,
    idempotencyKey = `hand-${randomUUID()}`,
  ): Promise<{ id: string; status: string }> =>
    world.refundManager.request({
      requestedByUserId: 'admin',
      paymentTransactionId: chargeId,
      amountMinor,
      idempotencyKey,
      reason: 'asked',
    });

  const rows = async (chargeId: string): Promise<string[]> =>
    (await world.prisma.orm.public.Refund.where({ paymentTransactionId: chargeId }).all())
      .map((row) => row.status)
      .sort();

  const listed = async (chargeId: string): Promise<unknown> =>
    (await world.refundQueries.listRefundableTransactions()).find((row) => row.id === chargeId)
      ?.automaticRefund;

  it('keeps a PayPal hand refund open, and a retry resends it under the same gateway key', async () => {
    const chargeId = await bought();
    const key = `hand-${randomUUID()}`;
    world.paypal.refundCapture.mockRejectedValueOnce(new Error('timeout'));

    await expect(hand(chargeId, 500, key)).rejects.toMatchObject({
      code: 'REFUND_OUTCOME_UNKNOWN',
    });
    await expect(rows(chargeId)).resolves.toEqual(['PENDING']);
    await expect(listed(chargeId)).resolves.toBe('UNKNOWN');
    await expect(hand(chargeId, 500, key)).resolves.toMatchObject({ status: 'SUCCEEDED' });

    const [first, second] = world.paypal.refundCapture.mock.calls;
    expect(second?.[3]).toBe(first?.[3]);
    await expect(rows(chargeId)).resolves.toEqual(['SUCCEEDED']);
  });

  it('treats a new click for the same amount as that retry, and refuses another amount', async () => {
    const chargeId = await bought();
    world.paypal.refundCapture.mockRejectedValueOnce(new Error('timeout'));
    await hand(chargeId).catch(() => undefined);

    await expect(hand(chargeId, 700)).rejects.toMatchObject({ code: 'REFUND_OUTCOME_UNKNOWN' });
    expect(world.paypal.refundCapture).toHaveBeenCalledTimes(1);
    await expect(hand(chargeId)).resolves.toMatchObject({ status: 'SUCCEEDED' });
    await expect(rows(chargeId)).resolves.toEqual(['SUCCEEDED']);
  });

  it('blocks a Paymob retry and sends the admin to the dashboard', async () => {
    const chargeId = await bought(BillingGateway.PAYMOB);
    const key = `hand-${randomUUID()}`;
    world.paymob.refund.mockRejectedValueOnce(new Error('timeout'));

    for (const [amount, used] of [
      [500, key],
      [500, key],
      [500, `hand-${randomUUID()}`],
      [100, `hand-${randomUUID()}`],
    ] as const) {
      await expect(hand(chargeId, amount, used)).rejects.toMatchObject({
        code: 'REFUND_CHECK_GATEWAY_DASHBOARD',
      });
    }
    expect(world.paymob.refund).toHaveBeenCalledTimes(1);
    await expect(rows(chargeId)).resolves.toEqual(['PENDING']);
    await expect(listed(chargeId)).resolves.toBe('UNKNOWN');
  });

  it('still fails a refund the gateway refused, and allows another', async () => {
    const chargeId = await bought(BillingGateway.PAYMOB);
    world.paymob.refund.mockRejectedValueOnce(refused());

    await expect(hand(chargeId)).rejects.toMatchObject({ code: 'GATEWAY_UNAVAILABLE' });
    await expect(hand(chargeId)).resolves.toMatchObject({ status: 'SUCCEEDED' });
    await expect(rows(chargeId)).resolves.toEqual(['FAILED', 'SUCCEEDED']);
  });

  it('keeps a Paymob automatic refund with a lost answer visible and never resends it', async () => {
    const { userId, sessionId } = await refusedPaymob();
    world.paymob.refund.mockRejectedValue(new Error('timeout'));
    await compensatePaymob(userId, sessionId).catch(() => undefined);
    const charge = await must(world.prisma.orm.public.PaymentTransaction.where({ userId }).first());

    await compensatePaymob(userId, sessionId);
    const due = await world.refunds.listRetryableAutomaticCompensations(
      new Date(Date.now() + 30 * DAY_MS),
      1000,
    );

    expect(world.paymob.refund).toHaveBeenCalledTimes(1);
    expect(due.map((item) => item.refund.userId)).not.toContain(userId);
    await expect(rows(charge.id)).resolves.toEqual(['PENDING']);
    await expect(listed(charge.id)).resolves.toBe('UNKNOWN');
  });

  it('returns a second and a third successful payment on one Paymob checkout', async () => {
    const userId = newUser();
    const session = await insertSession(world, userId, { gateway: BillingGateway.PAYMOB });
    for (const nth of ['first', 'second', 'third']) {
      await world.activation.activate(payment(session.id, `${nth}-${session.id}`));
    }
    // A redelivery of the third changes nothing.
    await world.activation.activate(payment(session.id, `third-${session.id}`));

    expect(world.paymob.refund.mock.calls.map((call) => call[0])).toEqual([
      `second-${session.id}`,
      `third-${session.id}`,
    ]);
    await expect(
      world.prisma.orm.public.Refund.where({ userId, status: 'SUCCEEDED' })
        .aggregate((found) => ({ total: found.count() }))
        .then((found) => found.total),
    ).resolves.toBe(2);
  });

  it('never moves a cancelled subscription back to past due', async () => {
    const userId = newUser();
    const id = await insertSubscription(world, userId, {
      status: SubscriptionStatus.CANCELLED,
      uniqueActiveKey: null,
    });

    await world.lifecycle.markPastDue(id, userId, 'late-event');

    await expect(
      must(world.prisma.orm.public.Subscription.where({ id }).first()),
    ).resolves.toMatchObject({ status: 'CANCELLED', uniqueActiveKey: null });
    await expect(
      world.prisma.orm.public.OutboxEvent.where({ aggregateId: id })
        .aggregate((found) => ({ total: found.count() }))
        .then((found) => found.total),
    ).resolves.toBe(0);
  });

  it('answers a double click with the first refund', async () => {
    for (let round = 0; round < 20; round += 1) {
      const chargeId = await bought();
      const key = `hand-${randomUUID()}`;
      const amount = round % 2 === 0 ? 500 : PRICE_MINOR;

      const [first, second] = await Promise.all([
        hand(chargeId, amount, key),
        hand(chargeId, amount, key),
      ]);

      expect(first.id).toBe(second.id);
      await expect(rows(chargeId)).resolves.toEqual(['SUCCEEDED']);
    }
    expect(world.paypal.refundCapture).toHaveBeenCalledTimes(20);
  }, 60_000);
});
