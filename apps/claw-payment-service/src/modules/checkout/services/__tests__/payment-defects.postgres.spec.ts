// Five review findings over a REAL PostgreSQL. Gateways are mocks; PAYMENT_RACE_PG_URL, throwaway only.
import { randomUUID } from 'node:crypto';
import { vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { all } from '@prisma/orm-postgres/orm-client';
import { BillingGateway } from '@claw/shared-types';

import { CheckoutSessionRepository } from '../../../billing/repositories/checkout-session.repository';
import { PaymobAdapter } from '../../../gateways/paymob/paymob.adapter';
import { ReconciliationRepository } from '../../../reconciliation/repositories/reconciliation.repository';
import { GatewayReconciliationService } from '../../../reconciliation/services/gateway-reconciliation.service';
import { PaymobWebhookService } from '../../../webhooks/services/paymob-webhook.service';
import { WebhookEventRepository } from '../../../webhooks/repositories/webhook-event.repository';
import {
  buildRealWorld,
  captured,
  DAY_MS,
  insertSession,
  insertSubscription,
  must,
  newUser,
  payment,
  PRICE_MINOR,
  type RealWorld,
} from './support/real-database.harness';

const URL = process.env['PAYMENT_RACE_PG_URL'] as string;

describe.skipIf(process.env['PAYMENT_RACE_PG_URL'] === undefined)('payment defects', () => {
  let world: RealWorld;
  beforeAll(async () => {
    for (const l of ['debug', 'log', 'warn', 'error'] as const) {
      vi.spyOn(Logger.prototype, l).mockImplementation(() => undefined);
    }
    world = await buildRealWorld(URL);
  }, 60_000);
  afterAll(async () => world.prisma.close());

  const dump = async (userId: string) => ({
    subs: (await world.prisma.orm.public.Subscription.where({ userId }).all()).map((r) => r.status),
    sessions: (await world.prisma.orm.public.CheckoutSession.where({ userId }).all()).map(
      (r) => `${r.status}:${r.failureCode}`,
    ),
    charges: (await world.prisma.orm.public.PaymentTransaction.where({ userId }).all()).map(
      (r) =>
        `${r.type}:${String(r.providerTransactionId).slice(0, 6)}:${r.subscriptionId ? 'plan' : 'noplan'}`,
    ),
    refunds: (await world.prisma.orm.public.Refund.where({ userId }).all()).map(
      (r) => `${r.status}:auto=${r.automatic}`,
    ),
  });

  it('returns a second successful Paymob payment on a completed checkout', async () => {
    const u = newUser();
    const s = await insertSession(world, u, { gateway: BillingGateway.PAYMOB });
    world.paymob.refund.mockClear();
    await world.activation.activate(payment(s.id, `first-${randomUUID()}`));
    await world.activation.activate(payment(s.id, `secnd-${randomUUID()}`));
    expect(world.paymob.refund).toHaveBeenCalledTimes(1);
    await expect(dump(u)).resolves.toMatchObject({
      subs: ['ACTIVE'],
      refunds: ['SUCCEEDED:auto=true'],
    });
  });

  it('refunds a capture the PayPal webhook could not activate', async () => {
    const u = newUser();
    const s = await insertSession(world, u);
    await insertSubscription(world, u, {
      currentPeriodEnd: new Date(Date.now() + 10 * DAY_MS),
      entitlementValidUntil: new Date(Date.now() + 13 * DAY_MS),
    });
    world.paypal.getOrder.mockResolvedValue(captured(`capt2-${randomUUID()}`));
    world.paypal.refundCapture.mockClear();
    const body = JSON.stringify({
      id: `evt-${randomUUID()}`,
      event_type: 'PAYMENT.CAPTURE.COMPLETED',
      resource: { custom_id: s.id },
    });
    const out = await world.paypalWebhook.handle(body, {} as never).then(
      (r) => r.outcome,
      (e: Error) => `threw ${e.message}`,
    );
    const again = await world.paypalWebhook.handle(body, {} as never).then(
      (r) => r.outcome,
      (e: Error) => `threw ${e.message}`,
    );
    expect([out, again]).toEqual([expect.stringContaining('threw'), 'DUPLICATE']);
    expect(world.paypal.refundCapture).toHaveBeenCalledTimes(1);
    await expect(dump(u)).resolves.toMatchObject({
      subs: ['ACTIVE'],
      refunds: ['SUCCEEDED:auto=true'],
    });
  });

  it('reaches a paid checkout behind 50 abandoned ones', async () => {
    // Sessions left by earlier specs would share the queue.
    await world.prisma.orm.public.CheckoutSession.where(() => all()).updateAndCount({
      status: 'EXPIRED',
    });
    const old = new Date(Date.now() - 5 * DAY_MS);
    for (let i = 0; i < 50; i += 1) {
      await insertSession(world, newUser(), { expiresAt: old, createdAt: old });
    }
    const u = newUser();
    const s = await insertSession(world, u, {
      status: 'CAPTURING' as never,
      expiresAt: new Date(Date.now() - 1000),
    });
    const repo = new CheckoutSessionRepository(world.prisma as never);
    const seen: string[] = [];
    const paypal = {
      getOrder: vi.fn(async (orderId: string) => {
        seen.push(orderId);
        return {
          verified: false,
          mismatchReason: 'NO_CAPTURE',
          status: 'CREATED',
          captureId: null,
          amountMinor: null,
          currency: null,
        };
      }),
    };
    const rec = new GatewayReconciliationService(
      repo,
      paypal as never,
      {} as never,
      world.activation,
      world.compensation,
      new ReconciliationRepository(world.prisma as never),
    );
    for (let i = 0; i < 3; i += 1) {
      const run = await new ReconciliationRepository(world.prisma as never).createRun();
      await rec.reconcile(run.id, new Date());
    }
    expect(seen).toContain(s.orderId);
  });

  it('gives no plan for the callback of a refund', async () => {
    const u = newUser();
    const s = await insertSession(world, u, { gateway: BillingGateway.PAYMOB });
    const saleId = `7${Date.now()}`;
    const refundId = `8${Date.now()}`;
    const txn = (id: string, extra: object) => ({
      id,
      success: true,
      pending: false,
      is_refunded: false,
      is_voided: false,
      currency: 'USD',
      amount_cents: PRICE_MINOR,
      order: { merchant_order_id: s.id },
      ...extra,
    });
    const verify = (t: object) =>
      (
        PaymobAdapter as never as { verifyTransaction: (a: object, b: object) => object }
      ).verifyTransaction(t, {
        amountMinor: PRICE_MINOR,
        currency: 'USD',
        checkoutSessionId: s.id,
      });
    const byId: Record<string, object> = {
      [saleId]: txn(saleId, {}),
      [refundId]: txn(refundId, { is_refund: true }),
    };
    const paymob = {
      verifyCallback: vi.fn(async () => ({ mismatchReason: null })),
      fetchTransaction: vi.fn(async (id: string) => verify(byId[id] as object)),
    };
    const hook = new PaymobWebhookService(
      paymob as never,
      new WebhookEventRepository(world.prisma as never),
      new CheckoutSessionRepository(world.prisma as never),
      world.activation,
      world.compensation,
    );
    const lifecycle = vi
      .spyOn(world.lifecycle, 'activateFromVerifiedPayment')
      .mockRejectedValueOnce(new Error('db blip'));
    const send = (id: string) =>
      hook.handle(JSON.stringify({ obj: txn(id, {}) }), 'h').then(
        (r) => r.outcome,
        (e: Error) => `threw ${e.message}`,
      );
    await send(saleId);
    await expect(dump(u)).resolves.toMatchObject({ refunds: ['SUCCEEDED:auto=true'] });
    await send(refundId);
    await expect(dump(u)).resolves.toMatchObject({ subs: [] });
    lifecycle.mockRestore();
  });

  it('never refunds by itself a payment that bought a plan', async () => {
    const u = newUser();
    const s = await insertSession(world, u, { gateway: BillingGateway.PAYMOB });
    const tx = `legit-${randomUUID()}`;
    const stale = await must(world.prisma.orm.public.CheckoutSession.where({ id: s.id }).first());
    await world.activation.activate(payment(s.id, tx));
    world.paymob.fetchTransactionByReference.mockResolvedValue({
      verified: true,
      transactionId: tx,
      amountMinor: PRICE_MINOR,
      currency: 'USD',
    });
    const spy = vi
      .spyOn(CheckoutSessionRepository.prototype, 'findById')
      .mockResolvedValueOnce(stale)
      .mockResolvedValueOnce(stale)
      .mockRejectedValueOnce(new Error('db blip'));
    world.paymob.refund.mockClear();
    await world.paymobReturn.complete({ userId: u, sessionId: s.id }).then(
      (r) => r.status,
      (e: Error) => `threw ${e.message}`,
    );
    spy.mockRestore();
    expect(world.paymob.refund).not.toHaveBeenCalled();
    await expect(dump(u)).resolves.toMatchObject({ subs: ['ACTIVE'], refunds: [] });
  });
});
