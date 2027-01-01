// A refund call that is still open, or died, over a REAL PostgreSQL. Gateways are mocks.
// Switched on like refund-races.postgres.spec.ts: PAYMENT_RACE_PG_URL, a THROWAWAY database only.
import { randomUUID } from 'node:crypto';
import { vi } from 'vitest';
import { HttpStatus, Logger } from '@nestjs/common';
import { BillingErrorCode, BillingGateway } from '@claw/shared-types';

import { BillingException } from '../../../../common/errors';
import {
  buildRealWorld,
  DAY_MS,
  insertSession,
  insertSubscription,
  insertTopupSession,
  must,
  newUser,
  payment,
  PRICE_MINOR,
  type RealWorld,
} from '../../../checkout/services/__tests__/support/real-database.harness';

const URL = process.env['PAYMENT_RACE_PG_URL'];
const HOUR_MS = 3_600_000;

const refused = (): BillingException =>
  new BillingException(BillingErrorCode.PAYMENT_NOT_VERIFIED, HttpStatus.BAD_REQUEST, {
    gatewayRefused: true,
  });

// A gateway call that stays open until the test lets it go (or never: the process "died").
function openCall(): { promise: Promise<never>; drop: () => void; started: () => Promise<void> } {
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<never>((_resolve, fail) => {
    reject = fail;
  });
  return {
    promise,
    drop: () => reject(new Error('timeout')),
    started: async () => new Promise((resolve) => setTimeout(resolve, 300)),
  };
}

describe.skipIf(URL === undefined)('a refund call in flight', () => {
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
    world.wallet.read.mockResolvedValue({ purchasedMicroUsd: 1e12, availableMicroUsd: 1e12 });
  });

  const bought = async (gateway = BillingGateway.PAYPAL): Promise<string> => {
    const userId = newUser();
    const session = await insertSession(world, userId, { gateway });
    await world.activation.activate(payment(session.id, `cap-${session.id}`));
    return (await must(world.prisma.orm.public.PaymentTransaction.where({ userId }).first())).id;
  };

  const topup = async (): Promise<string> => {
    const userId = newUser();
    const session = await insertTopupSession(world, userId);
    await world.activation.activate(payment(session.id, `cap-${session.id}`));
    return (await must(world.prisma.orm.public.PaymentTransaction.where({ userId }).first())).id;
  };

  const hand = (
    chargeId: string,
    amountMinor = 500,
    requestedByUserId = 'admin',
  ): Promise<{ status: string }> =>
    world.refundManager.request({
      requestedByUserId,
      paymentTransactionId: chargeId,
      amountMinor,
      idempotencyKey: `hand-${randomUUID()}`,
      reason: 'asked',
    });

  const rows = async (chargeId: string): Promise<string[]> =>
    (await world.prisma.orm.public.Refund.where({ paymentTransactionId: chargeId }).all())
      .map((row) => row.status)
      .sort();

  const listed = async (chargeId: string): Promise<unknown> =>
    (await world.refundQueries.listRefundableTransactions()).find((row) => row.id === chargeId)
      ?.automaticRefund;

  const age = async (chargeId: string, byMs: number): Promise<void> => {
    const past = new Date(Date.now() - byMs);
    await world.prisma.orm.public.Refund.where({ paymentTransactionId: chargeId }).updateAndCount({
      updatedAt: past,
      createdAt: past,
    });
  };

  const refusedPaymob = async (): Promise<{
    chargeId: () => Promise<string>;
    go: () => Promise<void>;
  }> => {
    const userId = newUser();
    await insertSubscription(world, userId, {
      currentPeriodEnd: new Date(Date.now() + 10 * DAY_MS),
    });
    const session = await insertSession(world, userId, { gateway: BillingGateway.PAYMOB });
    await world.activation
      .activate(payment(session.id, `cap-${session.id}`))
      .catch(() => undefined);
    return {
      chargeId: async () =>
        (await must(world.prisma.orm.public.PaymentTransaction.where({ userId }).first())).id,
      go: () =>
        world.compensation.compensate({
          checkoutSessionId: session.id,
          userId,
          gateway: BillingGateway.PAYMOB,
          providerTransactionId: `cap-${session.id}`,
          providerOrderId: null,
          amountMinor: PRICE_MINOR,
          currency: 'USD',
          failureCode: 'PAYMENT_NOT_VERIFIED',
          reason: 'POST_CAPTURE_ACTIVATION_FAILURE',
        }),
    };
  };

  it('never sends one Paymob automatic refund twice, even when the process dies', async () => {
    const capture = await refusedPaymob();
    const call = openCall();
    world.paymob.refund.mockImplementationOnce(() => call.promise);

    void capture.go().catch(() => undefined);
    await call.started();
    await capture.go().catch(() => undefined);
    const due = await world.refunds.listRetryableAutomaticCompensations(
      new Date(Date.now() + HOUR_MS),
      1000,
    );
    const chargeId = await capture.chargeId();

    expect(world.paymob.refund).toHaveBeenCalledTimes(1);
    expect(due.filter((row) => row.refund.paymentTransactionId === chargeId)).toEqual([]);
    await expect(listed(chargeId)).resolves.toBe('PENDING');
    await age(chargeId, HOUR_MS);
    await expect(listed(chargeId)).resolves.toBe('UNKNOWN');
  });

  it('shows a hand refund whose process died as unknown, and PayPal can then be asked again', async () => {
    const chargeId = await bought();
    const call = openCall();
    world.paypal.refundCapture.mockImplementationOnce(() => call.promise);
    void hand(chargeId).catch(() => undefined);
    await call.started();

    await expect(hand(chargeId)).rejects.toMatchObject({ code: 'REFUND_IN_PROGRESS' });
    await age(chargeId, HOUR_MS);
    await expect(listed(chargeId)).resolves.toBe('UNKNOWN');
    await expect(hand(chargeId)).resolves.toMatchObject({ status: 'SUCCEEDED' });
    const [first, second] = world.paypal.refundCapture.mock.calls;
    expect(second?.[3]).toBe(first?.[3]);
    await expect(rows(chargeId)).resolves.toEqual(['SUCCEEDED']);
  });

  it('sends only one of two equal refunds two admins start at once', async () => {
    for (let round = 0; round < 20; round += 1) {
      const chargeId = await bought(BillingGateway.PAYMOB);
      world.paymob.refund.mockClear();
      world.paymob.refund.mockImplementation(
        () =>
          new Promise((resolve) =>
            setTimeout(() => resolve({ refundId: `rf-${randomUUID()}` }), 50),
          ),
      );

      const settled = await Promise.allSettled([
        hand(chargeId, 500, 'admin-a'),
        hand(chargeId, 500, 'admin-b'),
      ]);

      expect(world.paymob.refund).toHaveBeenCalledTimes(1);
      const losers = settled.filter((one) => one.status === 'rejected');
      expect(losers).toHaveLength(1);
      expect(losers[0]).toMatchObject({ reason: { code: 'REFUND_IN_PROGRESS' } });
      await expect(rows(chargeId)).resolves.toEqual(['SUCCEEDED']);
    }
  }, 120_000);

  it('does not resend a top-up refund once the credit has been spent', async () => {
    const chargeId = await topup();
    world.paypal.refundCapture.mockRejectedValueOnce(new Error('timeout'));
    await hand(chargeId, 1000).catch(() => undefined);
    world.wallet.read.mockResolvedValue({ purchasedMicroUsd: 0, availableMicroUsd: 0 });

    await expect(hand(chargeId, 1000)).rejects.toMatchObject({
      code: 'REFUND_EXCEEDS_UNSPENT_CREDIT',
    });

    expect(world.paypal.refundCapture).toHaveBeenCalledTimes(1);
    await expect(rows(chargeId)).resolves.toEqual(['PENDING']);
    await expect(listed(chargeId)).resolves.toBe('UNKNOWN');
  });

  it('keeps the reservation when a resend is refused', async () => {
    const chargeId = await bought();
    world.paypal.refundCapture
      .mockRejectedValueOnce(new Error('timeout'))
      .mockRejectedValueOnce(refused());
    await hand(chargeId).catch(() => undefined);

    await expect(hand(chargeId)).rejects.toMatchObject({ code: 'REFUND_OUTCOME_UNKNOWN' });

    await expect(rows(chargeId)).resolves.toEqual(['PENDING']);
    await expect(listed(chargeId)).resolves.toBe('UNKNOWN');
  });

  it('does not resend once PayPal may have forgotten the request id', async () => {
    const chargeId = await bought();
    world.paypal.refundCapture.mockRejectedValueOnce(new Error('timeout'));
    await hand(chargeId).catch(() => undefined);
    await age(chargeId, 31 * DAY_MS);

    await expect(hand(chargeId)).rejects.toMatchObject({ code: 'REFUND_CHECK_GATEWAY_DASHBOARD' });

    expect(world.paypal.refundCapture).toHaveBeenCalledTimes(1);
  });
});
