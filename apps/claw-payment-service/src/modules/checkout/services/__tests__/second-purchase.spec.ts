import { vi } from 'vitest';
import { BillingGateway, CheckoutPurpose, SubscriptionStatus } from '@claw/shared-types';
import { Logger } from '@nestjs/common';

import { AppConfig } from '../../../../app/config/app.config';
import { RefundQueryService } from '../../../refunds/services/refund-query.service';
import {
  buildWorld,
  DAY_MS,
  holderRow,
  sessionRow,
  START,
  type World,
} from './support/second-purchase.harness';

const captured = (captureId: string): Record<string, unknown> => ({
  verified: true,
  captureId,
  amountMinor: 1999,
  currency: 'USD',
});

const paidOnPaymob = (transactionId: string): Record<string, unknown> => ({
  verified: true,
  transactionId,
  amountMinor: 1999,
  currency: 'USD',
});

const complete = (world: World, sessionId: string): Promise<unknown> =>
  world.paypalReturn.completeSdk({ userId: 'user-1', sessionId, providerOrderId: 'ORDER-1' });

describe('a customer is never charged for a second plan they cannot receive', () => {
  let world: World;

  beforeEach(async () => {
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      FRONTEND_URL: 'https://claw.local',
    } as ReturnType<typeof AppConfig.get>);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    world = await buildWorld();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('opening a checkout', () => {
    it.each([
      ['ACTIVE', holderRow()],
      ['CANCEL_AT_PERIOD_END', holderRow({ status: SubscriptionStatus.CANCEL_AT_PERIOD_END })],
      [
        'PAST_DUE with paid time left',
        holderRow({
          status: SubscriptionStatus.PAST_DUE,
          gracePeriodEndsAt: new Date(Date.now() + DAY_MS),
        }),
      ],
      [
        'in grace while a gateway subscription can still collect',
        holderRow({
          status: SubscriptionStatus.PAST_DUE,
          currentPeriodEnd: new Date(Date.now() - DAY_MS),
          gracePeriodEndsAt: new Date(Date.now() + DAY_MS),
          gatewaySubscriptionLookupHash: 'hash',
        }),
      ],
      [
        'ended but still tied to a gateway subscription',
        holderRow({
          currentPeriodEnd: new Date(Date.now() - DAY_MS),
          encryptedGatewaySubscriptionId: 'secret-id',
        }),
      ],
    ])('is refused while the holder is %s, with no gateway call', async (_name, holder) => {
      world.subscription.insert(holder);

      await expect(world.checkout.start(START)).rejects.toMatchObject({
        code: 'SUBSCRIPTION_ALREADY_ACTIVE',
      });
      expect(world.paypal.createOrder).not.toHaveBeenCalled();
      expect(world.paymob.createIntention).not.toHaveBeenCalled();
      expect(world.checkoutSession.rows).toHaveLength(0);
    });

    it('still replays the original session for a repeated request', async () => {
      world.subscription.insert(holderRow());
      world.checkoutSession.insert(sessionRow());

      const view = await world.checkout.start({ ...START, idempotencyKey: 'idem-tab' });

      expect(view.id).toBe('cs-1');
      expect(world.paypal.createOrder).not.toHaveBeenCalled();
    });

    it.each([
      [
        'ACTIVE with its paid period over',
        holderRow({ currentPeriodEnd: new Date(Date.now() - DAY_MS) }),
      ],
      [
        'PAST_DUE inside its grace window',
        holderRow({
          status: SubscriptionStatus.PAST_DUE,
          currentPeriodEnd: new Date(Date.now() - DAY_MS),
          gracePeriodEndsAt: new Date(Date.now() + DAY_MS),
        }),
      ],
      [
        'PAST_DUE with the grace window closed',
        holderRow({
          status: SubscriptionStatus.PAST_DUE,
          currentPeriodEnd: new Date(Date.now() - 9 * DAY_MS),
          gracePeriodEndsAt: new Date(Date.now() - DAY_MS),
        }),
      ],
    ])('lets a customer buy again when %s, not yet marked EXPIRED', async (_name, holder) => {
      world.subscription.insert(holder);

      await world.checkout.start(START);

      expect(world.paypal.createOrder).toHaveBeenCalledTimes(1);
      // Nothing is taken away before the new payment arrives.
      expect(world.subscription.rows[0]?.['uniqueActiveKey']).toBe('user-1');
    });

    it('keeps the plan change path open', async () => {
      world.subscription.insert(holderRow());

      await world.checkout.startPlanChange({
        userId: 'user-1',
        userEmail: 'buyer@example.com',
        gateway: BillingGateway.PAYPAL,
        idempotencyKey: 'idem-upgrade',
        prorationQuoteId: 'quote-1',
        subscriptionId: 'sub-1',
        targetPlanId: 'plan-max',
        targetPlanSlug: 'max',
        targetPriceVersionId: 'ppv-2',
        billingInterval: START.billingInterval,
        amountDueMinor: 500,
        currency: 'USD',
      });

      expect(world.paypal.createOrder).toHaveBeenCalledTimes(1);
    });
  });

  describe('buying again after the paid period ended', () => {
    it.each([
      ['ACTIVE', {}],
      [
        'PAST_DUE with grace closed',
        { status: SubscriptionStatus.PAST_DUE, gracePeriodEndsAt: new Date(Date.now() - DAY_MS) },
      ],
    ])('replaces an ended %s row in the activation and grants the new one', async (_name, past) => {
      world.subscription.insert(
        holderRow({
          ...past,
          currentPeriodEnd: new Date(Date.now() - DAY_MS),
          scheduledPlanId: 'plan-free',
          scheduledEffectiveAt: new Date(),
        }),
      );
      world.checkoutSession.insert(sessionRow());
      world.paypal.captureOrder.mockResolvedValue(captured('CAP-1'));

      await complete(world, 'cs-1');

      expect(world.subscription.rows[0]).toMatchObject({
        status: SubscriptionStatus.EXPIRED,
        uniqueActiveKey: null,
        scheduledPlanId: null,
        scheduledEffectiveAt: null,
      });
      expect(world.subscription.rows[1]).toMatchObject({
        status: SubscriptionStatus.ACTIVE,
        uniqueActiveKey: 'user-1',
      });
      expect(world.refund.rows).toHaveLength(0);
    });
  });

  describe('two open tabs, PayPal', () => {
    it('refuses BEFORE capture, so no money moves', async () => {
      world.subscription.insert(holderRow());
      world.checkoutSession.insert(sessionRow());

      await expect(complete(world, 'cs-1')).rejects.toMatchObject({
        code: 'SUBSCRIPTION_ALREADY_ACTIVE',
      });

      expect(world.paypal.captureOrder).not.toHaveBeenCalled();
      expect(world.checkoutSession.rows[0]).toMatchObject({
        status: 'FAILED',
        failureCode: 'SUBSCRIPTION_ALREADY_ACTIVE',
      });
      expect(world.paymentTransaction.rows).toHaveLength(0);
    });

    it('does not check an upgrade, which is meant to have a holder', async () => {
      world.subscription.insert(holderRow());
      world.checkoutSession.insert(
        sessionRow({
          purpose: CheckoutPurpose.UPGRADE,
          subscriptionId: 'sub-1',
          prorationQuoteId: 'quote-1',
        }),
      );
      world.paypal.captureOrder.mockResolvedValue(captured('CAP-1'));

      await expect(complete(world, 'cs-1')).rejects.toBeDefined();

      expect(world.paypal.captureOrder).toHaveBeenCalledTimes(1);
    });

    it('records and refunds a payment captured before the other tab won', async () => {
      world.checkoutSession.insert(sessionRow());
      world.paypal.captureOrder.mockImplementation(async () => {
        world.subscription.insert(holderRow());
        return captured('CAP-2');
      });

      await expect(complete(world, 'cs-1')).rejects.toMatchObject({
        code: 'SUBSCRIPTION_ALREADY_ACTIVE',
      });

      expect(world.subscription.rows).toHaveLength(1);
      expect(world.paymentTransaction.rows).toEqual([
        expect.objectContaining({
          status: 'CAPTURED',
          subscriptionId: null,
          providerTransactionId: 'CAP-2',
          amountMinor: 1999,
          failureCode: 'SUBSCRIPTION_ALREADY_ACTIVE',
        }),
      ]);
      expect(world.refund.rows).toEqual([
        expect.objectContaining({
          status: 'SUCCEEDED',
          automatic: true,
          amountMinor: 1999,
          idempotencyKey: 'automatic:cs-1',
          providerIdempotencyKey: 'auto-refund:cs-1',
        }),
      ]);
      expect(world.checkoutSession.rows[0]?.['status']).toBe('FAILED');
    });

    it('keeps the refund PENDING with a retry time when PayPal will not refund yet', async () => {
      world.checkoutSession.insert(sessionRow());
      world.paypal.captureOrder.mockImplementation(async () => {
        world.subscription.insert(holderRow());
        return captured('CAP-2');
      });
      world.paypal.refundCapture.mockRejectedValue(new Error('down'));

      await expect(complete(world, 'cs-1')).rejects.toBeDefined();

      expect(world.refund.rows[0]).toMatchObject({
        status: 'PENDING',
        failureCode: 'GATEWAY_UNAVAILABLE',
        nextAttemptAt: expect.any(Date),
      });
    });
  });

  describe('two open tabs, Paymob (it captures on its own side)', () => {
    it('records the second payment and returns it in full', async () => {
      world.checkoutSession.insert(sessionRow({ gateway: BillingGateway.PAYMOB }));
      world.subscription.insert(holderRow());
      world.paymob.fetchTransactionByReference.mockResolvedValue(paidOnPaymob('PM-TX-2'));

      await expect(
        world.paymobReturn.complete({ userId: 'user-1', sessionId: 'cs-1' }),
      ).rejects.toMatchObject({ code: 'SUBSCRIPTION_ALREADY_ACTIVE' });

      expect(world.paymentTransaction.rows[0]).toMatchObject({
        status: 'CAPTURED',
        failureCode: 'SUBSCRIPTION_ALREADY_ACTIVE',
      });
      expect(world.paymob.refund).toHaveBeenCalledWith('PM-TX-2', 1999, 'auto-refund:cs-1');
    });

    it('never refunds the winner when the same session is activated twice at once', async () => {
      world.checkoutSession.insert(sessionRow({ gateway: BillingGateway.PAYMOB }));
      world.paymob.fetchTransactionByReference.mockResolvedValue(paidOnPaymob('PM-TX-1'));
      // The webhook finishes after the browser path has passed its status check.
      world.customers.ensureForUser.mockImplementationOnce(async () => {
        await world.activation.activate({
          checkoutSessionId: 'cs-1',
          providerTransactionId: 'PM-TX-1',
          amountMinor: 1999,
          currency: 'USD',
          correlationId: 'webhook',
        });
        return { id: 'bc-1' };
      });

      await world.paymobReturn.complete({ userId: 'user-1', sessionId: 'cs-1' });

      expect(world.subscription.rows).toHaveLength(1);
      expect(world.paymob.refund).not.toHaveBeenCalled();
      expect(world.refund.rows).toHaveLength(0);
    });
  });

  describe('what an administrator can do with a refused payment', () => {
    it('lists it and refunds it with the existing admin refund', async () => {
      world.checkoutSession.insert(sessionRow());
      world.subscription.insert(holderRow());

      // The webhook path records the refused payment and sends nothing back itself.
      await expect(
        world.activation.activate({
          checkoutSessionId: 'cs-1',
          providerTransactionId: 'CAP-2',
          amountMinor: 1999,
          currency: 'USD',
          correlationId: 'webhook',
        }),
      ).rejects.toMatchObject({ code: 'SUBSCRIPTION_ALREADY_ACTIVE' });
      expect(world.paypal.refundCapture).not.toHaveBeenCalled();
      await expect(world.refunds.listRefundableCharges()).resolves.toEqual([
        expect.objectContaining({ id: 'tx-1', subscriptionId: '', amountMinor: 1999 }),
      ]);

      await world.refundManager.request({
        requestedByUserId: 'admin-1',
        paymentTransactionId: 'tx-1',
        amountMinor: 1999,
        idempotencyKey: 'admin-key',
        reason: 'second purchase',
      });

      expect(world.paypal.refundCapture).toHaveBeenCalledTimes(1);
      await expect(
        new RefundQueryService(world.refunds).listRefundableTransactions(),
      ).resolves.toEqual([]);
    });

    it('records nothing for a failure that a retry can still fix', async () => {
      world.checkoutSession.insert(sessionRow());
      vi.spyOn(world.subscription, 'findUnique').mockRejectedValueOnce(new Error('database down'));

      await expect(
        world.activation.activate({
          checkoutSessionId: 'cs-1',
          providerTransactionId: 'CAP-2',
          amountMinor: 1999,
          currency: 'USD',
          correlationId: 'webhook',
        }),
      ).rejects.toThrow('database down');

      expect(world.paymentTransaction.rows).toHaveLength(0);
    });
  });

  describe('an automatic refund the gateway will not accept', () => {
    const refuseOnPaypal = async (): Promise<void> => {
      world.checkoutSession.insert(sessionRow());
      world.paypal.captureOrder.mockImplementation(async () => {
        world.subscription.insert(holderRow());
        return captured('CAP-2');
      });
      world.paypal.refundCapture.mockRejectedValue(new Error('gateway down'));
      await expect(complete(world, 'cs-1')).rejects.toBeDefined();
    };

    const retry = (): Promise<unknown> =>
      world.compensation.compensate({
        checkoutSessionId: 'cs-1',
        userId: 'user-1',
        gateway: BillingGateway.PAYPAL,
        providerTransactionId: 'CAP-2',
        providerOrderId: 'ORDER-1',
        amountMinor: 1999,
        currency: 'USD',
        failureCode: 'SUBSCRIPTION_ALREADY_ACTIVE',
        reason: 'POST_CAPTURE_ACTIVATION_FAILURE',
      });

    it('stops at the admin limit and stays visible as needing a person', async () => {
      await refuseOnPaypal();
      const queue = new RefundQueryService(world.refunds);
      await expect(queue.listRefundableTransactions()).resolves.toEqual([
        expect.objectContaining({ automaticRefund: 'PENDING' }),
      ]);

      for (let attempt = 0; attempt < 20; attempt += 1) {
        await retry().catch(() => undefined);
      }

      expect(world.paypal.refundCapture).toHaveBeenCalledTimes(12);
      expect(world.refund.rows).toEqual([
        expect.objectContaining({ status: 'FAILED', attempts: 12 }),
      ]);
      await expect(queue.listRefundableTransactions()).resolves.toEqual([
        expect.objectContaining({ automaticRefund: 'NEEDS_ATTENTION' }),
      ]);
    });
  });
});
