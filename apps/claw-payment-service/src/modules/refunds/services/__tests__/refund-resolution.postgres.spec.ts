// An admin records what became of an unanswered refund, over a REAL PostgreSQL. Gateways are mocks.
// Switched on like refund-races.postgres.spec.ts: PAYMENT_RACE_PG_URL, a THROWAWAY database only.
import { randomUUID } from 'node:crypto';
import { vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { BillingGateway, EventPattern, SubscriptionStatus } from '@claw/shared-types';

import {
  buildRealWorld,
  insertSession,
  insertTopupSession,
  must,
  newUser,
  payment,
  PRICE_MINOR,
  type RealWorld,
} from '../../../checkout/services/__tests__/support/real-database.harness';
import { outboxEventsOfUser } from '../../../outbox/utilities/outbox-events-of-user.utility';
import { RefundCompletionService } from '../refund-completion.service';
import { RefundResolutionService } from '../refund-resolution.service';
import { BillingRecordService } from '../../../billing/services/billing-record.service';
import { CreditTopupLifecycleService } from '../../../billing/services/credit-topup-lifecycle.service';
import { InvoiceWriteRepository } from '../../../billing/repositories/invoice-write.repository';
import { PaymentTransactionRepository } from '../../../billing/repositories/payment-transaction.repository';
import { OutboxRepository } from '../../../outbox/repositories/outbox.repository';
import { RefundResolutionOutcome } from '../../enums/refund-resolution-outcome.enum';

const URL = process.env['PAYMENT_RACE_PG_URL'];

describe.skipIf(URL === undefined)('closing an unanswered refund', () => {
  let world: RealWorld;
  let resolutions: RefundResolutionService;
  const audit = { record: vi.fn() };

  beforeAll(async () => {
    for (const level of ['debug', 'log', 'warn', 'error'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
    }
    world = await buildRealWorld(URL as string);
    const db = world.prisma as never;
    const records = new BillingRecordService(
      new PaymentTransactionRepository(db),
      new InvoiceWriteRepository(),
    );
    const outbox = new OutboxRepository(db);
    const completion = new RefundCompletionService(
      db,
      world.refunds,
      records,
      outbox,
      new CreditTopupLifecycleService(db, outbox, records),
    );
    resolutions = new RefundResolutionService(
      db,
      world.refunds,
      completion,
      world.paymob as never,
      audit as never,
    );
  }, 60_000);

  afterAll(async () => world.prisma.close());

  beforeEach(() => {
    audit.record.mockClear();
    world.paypal.refundCapture.mockReset().mockRejectedValue(new Error('timeout'));
    world.paymob.refund.mockReset().mockRejectedValue(new Error('timeout'));
    world.wallet.read.mockResolvedValue({ purchasedMicroUsd: 1e12, availableMicroUsd: 1e12 });
  });

  const lost = async ({
    gateway = BillingGateway.PAYMOB,
    topup = false,
    amount = PRICE_MINOR,
  } = {}): Promise<{ userId: string; chargeId: string; refundId: string }> => {
    const userId = newUser();
    const session = topup
      ? await insertTopupSession(world, userId)
      : await insertSession(world, userId, { gateway });
    await world.activation.activate(payment(session.id, `cap-${session.id}`));
    const charge = await must(world.prisma.orm.public.PaymentTransaction.where({ userId }).first());
    await world.refundManager
      .request({
        requestedByUserId: 'admin',
        paymentTransactionId: charge.id,
        amountMinor: amount,
        idempotencyKey: `hand-${randomUUID()}`,
        reason: 'asked',
      })
      .catch(() => undefined);
    const refund = await must(
      world.prisma.orm.public.Refund.where({ paymentTransactionId: charge.id }).first(),
    );
    world.paypal.refundCapture.mockClear();
    world.paymob.refund.mockClear();
    return { userId, chargeId: charge.id, refundId: refund.id };
  };

  const paid = (refundId: string, admin = 'admin-a'): Promise<unknown> =>
    resolutions.resolve(refundId, admin, {
      outcome: RefundResolutionOutcome.REFUNDED,
      providerReference: `dash-${refundId}`,
      note: 'seen in the dashboard',
    });

  const notPaid = (refundId: string, admin = 'admin-b'): Promise<unknown> =>
    resolutions.resolve(refundId, admin, {
      outcome: RefundResolutionOutcome.NOT_REFUNDED,
      note: 'nothing in the dashboard',
    });

  const booked = async (userId: string): Promise<{ reversals: number; events: string[] }> => ({
    reversals: await world.prisma.orm.public.PaymentTransaction.where({ userId, type: 'REFUND' })
      .aggregate((rows) => ({ total: rows.count() }))
      .then((found) => found.total),
    events: (
      await outboxEventsOfUser(world.prisma.orm, userId)
        .where((event) =>
          event.pattern.in([
            EventPattern.BILLING_PAYMENT_REFUNDED,
            EventPattern.BILLING_CREDIT_TOPUP_REVERSED,
          ]),
        )
        .all()
    ).map((event) => event.pattern),
  });

  const isSomeoneWaiting = async (): Promise<boolean> => {
    const rows = await world.prisma.query(
      world.prisma.raw.sql`
        SELECT count(*)::text AS "waiting" FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'`
        .returnsRow({ waiting: 'pg/text@1' })
        .build(),
    );
    return Number(rows[0]?.waiting ?? 0) > 0;
  };

  const sent = (): number =>
    world.paypal.refundCapture.mock.calls.length + world.paymob.refund.mock.calls.length;

  it('books a plan refund once, as if the answer had arrived, and sends nothing', async () => {
    const { userId, refundId } = await lost();

    await paid(refundId);

    await expect(booked(userId)).resolves.toEqual({
      reversals: 1,
      events: [EventPattern.BILLING_PAYMENT_REFUNDED],
    });
    const subscription = await must(world.prisma.orm.public.Subscription.where({ userId }).first());
    expect(subscription.status).toBe(SubscriptionStatus.REFUNDED);
    await expect(
      must(world.prisma.orm.public.Refund.where({ id: refundId }).first()),
    ).resolves.toMatchObject({ status: 'SUCCEEDED', providerRefundId: `dash-${refundId}` });
    expect(sent()).toBe(0);
  });

  it('takes the credit back for a refunded top-up', async () => {
    const { userId, refundId } = await lost({
      gateway: BillingGateway.PAYPAL,
      topup: true,
      amount: 1000,
    });

    await paid(refundId);

    await expect(booked(userId)).resolves.toEqual({
      reversals: 1,
      events: [EventPattern.BILLING_CREDIT_TOPUP_REVERSED],
    });
  });

  it('lifts the hold when nothing was refunded, and allows a new refund', async () => {
    const { userId, chargeId, refundId } = await lost();

    await notPaid(refundId);

    expect(sent()).toBe(0);
    await expect(booked(userId)).resolves.toEqual({ reversals: 0, events: [] });
    world.paymob.refund.mockResolvedValue({ refundId: `rf-${randomUUID()}` });
    await expect(
      world.refundManager.request({
        requestedByUserId: 'admin',
        paymentTransactionId: chargeId,
        amountMinor: PRICE_MINOR,
        idempotencyKey: `hand-${randomUUID()}`,
        reason: 'asked',
      }),
    ).resolves.toMatchObject({ status: 'SUCCEEDED' });
  });

  it('records who, when, the reference and the note, and writes an audit line', async () => {
    const { refundId } = await lost();

    await paid(refundId, 'admin-7');

    await expect(
      must(world.prisma.orm.public.RefundResolution.where({ refundId }).first()),
    ).resolves.toMatchObject({
      resolvedByUserId: 'admin-7',
      outcome: 'REFUNDED',
      providerReference: `dash-${refundId}`,
      note: 'seen in the dashboard',
      createdAt: expect.any(Date),
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ actorUserId: 'admin-7', refundId }),
    );
  });

  it('counts only one of two admins', async () => {
    for (let round = 0; round < 20; round += 1) {
      const { userId, refundId } = await lost();

      const settled = await Promise.allSettled([
        paid(refundId),
        round % 2 === 0 ? notPaid(refundId) : paid(refundId, 'admin-b'),
      ]);

      const losers = settled.filter((one) => one.status === 'rejected');
      expect(losers).toHaveLength(1);
      expect(losers[0]).toMatchObject({ reason: { code: 'REFUND_NOT_UNKNOWN' } });
      await expect(
        world.prisma.orm.public.RefundResolution.where({ refundId })
          .aggregate((rows) => ({ total: rows.count() }))
          .then((found) => found.total),
      ).resolves.toBe(1);
      expect((await booked(userId)).reversals).toBeLessThanOrEqual(1);
    }
  }, 120_000);

  it('never records "not refunded" over a re-ask that claimed the refund meanwhile', async () => {
    const { refundId } = await lost({ gateway: BillingGateway.PAYPAL });
    const read = world.refunds.findForResolution.bind(world.refunds);
    let claim: Promise<boolean> | undefined;
    vi.spyOn(world.refunds, 'findForResolution').mockImplementationOnce(async (id, tx) => {
      const row = await read(id, tx);
      let isDone = false;
      claim = world.refunds.claimResend(id).finally(() => {
        isDone = true;
      });
      // Go on once the re-ask has either written or is waiting for our lock.
      while (!isDone && !(await isSomeoneWaiting())) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      return row;
    });

    await notPaid(refundId);

    await expect(claim).resolves.toBe(false);
    await expect(
      must(world.prisma.orm.public.Refund.where({ id: refundId }).first()),
    ).resolves.toMatchObject({ status: 'FAILED', failureCode: 'CONFIRMED_NOT_REFUNDED' });
  });

  it('works only on an unanswered refund', async () => {
    const { refundId } = await lost();
    await notPaid(refundId);

    await expect(paid(refundId)).rejects.toMatchObject({ code: 'REFUND_NOT_UNKNOWN' });
    await expect(paid(`missing-${randomUUID()}`)).rejects.toMatchObject({
      code: 'REFUND_NOT_FOUND',
    });
  });

  it('refuses a reference another refund already carries', async () => {
    const first = await lost();
    const second = await lost();
    await paid(first.refundId);

    await expect(
      resolutions.resolve(second.refundId, 'admin-a', {
        outcome: RefundResolutionOutcome.REFUNDED,
        providerReference: `dash-${first.refundId}`,
        note: 'typed twice',
      }),
    ).rejects.toMatchObject({ code: 'REFUND_REFERENCE_IN_USE' });
  });

  it('shows what Paymob says without sending anything', async () => {
    const { refundId } = await lost();
    world.paymob.readRefundState.mockResolvedValue('NO_REFUND_SHOWN');

    await expect(resolutions.gatewayState(refundId)).resolves.toEqual({
      state: 'NO_REFUND_SHOWN',
    });
    expect(sent()).toBe(0);
  });
});
