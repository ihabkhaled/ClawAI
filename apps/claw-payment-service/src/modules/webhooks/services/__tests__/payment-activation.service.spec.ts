import { type Mock, vi } from 'vitest';
import { type CachedSettingsReader } from '@claw/shared-settings';
import {
  BillingErrorCode,
  BillingInterval,
  CheckoutPurpose,
  CheckoutSessionStatus,
} from '@claw/shared-types';

import {
  createLoadedSettingsReader,
  createSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { PaymentActivationService } from '../payment-activation.service';
import type { BillingCustomerRepository } from '../../repositories/billing-customer.repository';
import type { CheckoutSessionRepository } from '../../../billing/repositories/checkout-session.repository';
import type { SubscriptionLifecycleService } from '../../../billing/services/subscription-lifecycle.service';
import type { CreditTopupLifecycleService } from '../../../billing/services/credit-topup-lifecycle.service';

const PAYMENT = {
  checkoutSessionId: 'cs-1',
  providerTransactionId: 'CAP-1',
  amountMinor: 1999,
  currency: 'USD',
  correlationId: 'WH-1',
};

function makeSession(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'cs-1',
    userId: 'user-1',
    status: CheckoutSessionStatus.AWAITING_PAYMENT,
    gateway: 'PAYPAL',
    planId: 'plan-pro',
    planSlug: 'pro',
    planPriceVersionId: 'ppv-1',
    billingInterval: BillingInterval.MONTHLY,
    baseAmountMinor: 1999,
    baseCurrency: 'USD',
    chargeAmountMinor: 1999,
    chargeCurrency: 'USD',
    billingEmail: 'buyer@example.com',
    purpose: CheckoutPurpose.NEW_SUBSCRIPTION,
    subscriptionId: null,
    prorationQuoteId: null,
    creditPackageId: null,
    creditPackageVersionId: null,
    creditMicroUsd: null,
    ...overrides,
  };
}

describe('PaymentActivationService', () => {
  let sessions: { findById: Mock; markFailed: Mock };
  let customers: { ensureForUser: Mock };
  let lifecycle: {
    activateFromVerifiedPayment: Mock;
    activatePlanChangeFromVerifiedPayment: Mock;
  };
  let creditTopups: { activateFromVerifiedPayment: Mock };
  let service: PaymentActivationService;

  const buildService = (settings: CachedSettingsReader): PaymentActivationService =>
    new PaymentActivationService(
      sessions as unknown as CheckoutSessionRepository,
      customers as unknown as BillingCustomerRepository,
      lifecycle as unknown as SubscriptionLifecycleService,
      creditTopups as unknown as CreditTopupLifecycleService,
      settings,
      { findActiveByUserId: () => Promise.resolve(null) } as never,
      {} as never,
      { compensate: vi.fn() } as never,
    );

  const grantedWindowMs = async (): Promise<{ periodEndMs: number; graceMs: number }> => {
    sessions.findById.mockResolvedValue(makeSession());
    await service.activate(PAYMENT);
    const input = lifecycle.activateFromVerifiedPayment.mock.calls.at(-1)?.[0] as {
      periodEndMs: number;
      entitlementValidUntilMs: number;
    };
    return {
      periodEndMs: input.periodEndMs,
      graceMs: input.entitlementValidUntilMs - input.periodEndMs,
    };
  };

  beforeEach(async () => {
    sessions = { findById: vi.fn(), markFailed: vi.fn() };
    customers = { ensureForUser: vi.fn().mockResolvedValue({ id: 'bc-1' }) };
    // Returns an ActivationResult, not a bare id: activation now also records the
    // payment transaction and issues the invoice, and the caller reports the
    // invoice number in its log line.
    lifecycle = {
      activateFromVerifiedPayment: vi.fn().mockResolvedValue({
        subscriptionId: 'sub-1',
        transactionId: 'tx-1',
        invoiceNumber: 'CLAW-00000001',
      }),
      activatePlanChangeFromVerifiedPayment: vi.fn().mockResolvedValue({
        subscriptionId: 'sub-existing',
        transactionId: 'tx-upgrade',
        invoiceNumber: 'CLAW-00000002',
      }),
    };
    creditTopups = {
      activateFromVerifiedPayment: vi.fn().mockResolvedValue({
        paymentTransactionId: 'tx-topup',
        invoiceNumber: 'CLAW-00000003',
        outboxEventId: 'evt-1',
      }),
    };
    service = buildService(await createLoadedSettingsReader());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('activates a matching payment and asserts verification to the lifecycle', async () => {
    sessions.findById.mockResolvedValue(makeSession());

    await expect(service.activate(PAYMENT)).resolves.toBe('sub-1');

    expect(lifecycle.activateFromVerifiedPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentVerified: true,
        userId: 'user-1',
        planId: 'plan-pro',
        invoiceRecipientEmail: 'buyer@example.com',
      }),
    );
  });

  it('applies a paid upgrade to its existing subscription instead of creating another one', async () => {
    sessions.findById.mockResolvedValue(
      makeSession({
        purpose: CheckoutPurpose.UPGRADE,
        subscriptionId: 'sub-existing',
        prorationQuoteId: 'quote-1',
        baseAmountMinor: 500,
        chargeAmountMinor: 500,
      }),
    );

    await expect(service.activate({ ...PAYMENT, amountMinor: 500 })).resolves.toBe('sub-existing');

    expect(lifecycle.activatePlanChangeFromVerifiedPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        existingSubscriptionId: 'sub-existing',
        prorationQuoteId: 'quote-1',
        baseAmountMinor: 500,
      }),
    );
    expect(lifecycle.activateFromVerifiedPayment).not.toHaveBeenCalled();
  });

  it('fails closed when an upgrade session is missing its bound proration quote', async () => {
    sessions.findById.mockResolvedValue(
      makeSession({ purpose: CheckoutPurpose.UPGRADE, subscriptionId: 'sub-existing' }),
    );

    await expect(service.activate(PAYMENT)).rejects.toMatchObject({
      code: BillingErrorCode.PAYMENT_REFERENCE_MISMATCH,
    });
    expect(lifecycle.activatePlanChangeFromVerifiedPayment).not.toHaveBeenCalled();
    expect(lifecycle.activateFromVerifiedPayment).not.toHaveBeenCalled();
    expect(customers.ensureForUser).not.toHaveBeenCalled();
  });

  it('refuses a payment whose amount differs from what we recorded', async () => {
    // The gateway says one cent. Our session says $19.99. Accepting the
    // gateway's figure is exactly the bug that hands out a paid plan for free.
    sessions.findById.mockResolvedValue(makeSession());

    await expect(service.activate({ ...PAYMENT, amountMinor: 1 })).rejects.toMatchObject({
      code: BillingErrorCode.PAYMENT_AMOUNT_MISMATCH,
    });
    expect(lifecycle.activateFromVerifiedPayment).not.toHaveBeenCalled();
    expect(sessions.markFailed).toHaveBeenCalledWith('cs-1', 'PAYMENT_AMOUNT_MISMATCH');
  });

  it('refuses a payment in a different currency', async () => {
    sessions.findById.mockResolvedValue(makeSession());

    await expect(service.activate({ ...PAYMENT, currency: 'EGP' })).rejects.toMatchObject({
      code: BillingErrorCode.PAYMENT_AMOUNT_MISMATCH,
    });
    expect(lifecycle.activateFromVerifiedPayment).not.toHaveBeenCalled();
  });

  it('returns the existing subscription for a replayed completed session', async () => {
    // A second subscription for one payment would be a duplicate entitlement
    // and, at renewal, a duplicate charge.
    sessions.findById.mockResolvedValue(
      makeSession({ status: CheckoutSessionStatus.COMPLETED, subscriptionId: 'sub-existing' }),
    );

    await expect(service.activate(PAYMENT)).resolves.toBe('sub-existing');
    expect(lifecycle.activateFromVerifiedPayment).not.toHaveBeenCalled();
  });

  it('rejects a payment for an unknown session', async () => {
    sessions.findById.mockResolvedValue(null);

    await expect(service.activate(PAYMENT)).rejects.toMatchObject({
      code: BillingErrorCode.CHECKOUT_SESSION_NOT_FOUND,
    });
  });

  it('extends entitlement past the period end by the grace window', async () => {
    sessions.findById.mockResolvedValue(makeSession());

    await service.activate(PAYMENT);

    const input = lifecycle.activateFromVerifiedPayment.mock.calls[0]?.[0] as {
      periodEndMs: number;
      entitlementValidUntilMs: number;
    };
    // A renewal that lands a few hours late must not lock a paying customer
    // out mid-sentence.
    expect(input.entitlementValidUntilMs - input.periodEndMs).toBe(259_200_000);
  });

  it('sets entitlementValidUntil to the period end plus the stored grace setting', async () => {
    service = buildService(
      await createLoadedSettingsReader(async () => [
        storedRow('payment.billingGracePeriodMs', '7200000'),
      ]),
    );

    await expect(grantedWindowMs()).resolves.toMatchObject({ graceMs: 7_200_000 });
  });

  it('with grace 0 the entitlement ends exactly at the period end', async () => {
    service = buildService(
      await createLoadedSettingsReader(async () => [
        storedRow('payment.billingGracePeriodMs', '0'),
      ]),
    );

    await expect(grantedWindowMs()).resolves.toMatchObject({ graceMs: 0 });
  });

  it('reads the setting at the time of each grant, so a retune applies to the next activation only', async () => {
    let rows = [storedRow('payment.billingGracePeriodMs', '3600000')];
    const reader = await createLoadedSettingsReader(async () => rows);
    service = buildService(reader);
    const first = await grantedWindowMs();

    rows = [storedRow('payment.billingGracePeriodMs', '86400000', 2)];
    await reader.refresh();
    const second = await grantedWindowMs();

    expect([first.graceMs, second.graceMs]).toEqual([3_600_000, 86_400_000]);
    // The first grant was already handed to the lifecycle with its own window.
    const firstInput = lifecycle.activateFromVerifiedPayment.mock.calls[0]?.[0] as {
      periodEndMs: number;
      entitlementValidUntilMs: number;
    };
    expect(firstInput.entitlementValidUntilMs - firstInput.periodEndMs).toBe(3_600_000);
  });

  it('falls to the 3 day default and never throws when the registry is unreadable', async () => {
    const failing = createSettingsReader(async () => {
      throw new Error('settings table unreachable');
    });
    // Never loaded at all: the key must still resolve, not refuse.
    service = buildService(failing);
    await expect(grantedWindowMs()).resolves.toMatchObject({ graceMs: 259_200_000 });

    // A load attempt that failed leaves the same answer.
    await expect(failing.refresh()).resolves.toBe(false);
    await expect(grantedWindowMs()).resolves.toMatchObject({ graceMs: 259_200_000 });
  });

  it('activates on the canonical base amount, not the settled charge amount', async () => {
    // Paymob settles in EGP. The subscription's own price stays USD, or the
    // plan becomes unreadable after settlement.
    sessions.findById.mockResolvedValue(
      makeSession({ chargeAmountMinor: 97_391, chargeCurrency: 'EGP' }),
    );

    await service.activate({ ...PAYMENT, amountMinor: 97_391, currency: 'EGP' });

    expect(lifecycle.activateFromVerifiedPayment).toHaveBeenCalledWith(
      expect.objectContaining({ baseAmountMinor: 1999, baseCurrency: 'USD' }),
    );
  });
});

/**
 * The top-up branch of the single door.
 *
 * A credit top-up is a real purchase with a real invoice and no plan. These
 * cover the two failures that would matter most: minting a subscription from a
 * wallet purchase, and granting the same credit twice on a redelivered webhook.
 */
describe('PaymentActivationService — credit top-up', () => {
  let sessions: { findById: Mock; markFailed: Mock };
  let customers: { ensureForUser: Mock };
  let lifecycle: {
    activateFromVerifiedPayment: Mock;
    activatePlanChangeFromVerifiedPayment: Mock;
  };
  let creditTopups: { activateFromVerifiedPayment: Mock };
  let service: PaymentActivationService;

  const topupSession = (overrides: Record<string, unknown> = {}): Record<string, unknown> =>
    makeSession({
      purpose: CheckoutPurpose.CREDIT_TOPUP,
      planId: null,
      planSlug: null,
      planPriceVersionId: null,
      billingInterval: null,
      baseAmountMinor: 2500,
      baseCurrency: 'USD',
      chargeAmountMinor: 2500,
      chargeCurrency: 'USD',
      creditPackageId: 'pkg-25',
      creditPackageVersionId: 'cpv-9',
      creditMicroUsd: 15_000_000n,
      providerOrderId: 'order-1',
      ...overrides,
    });

  const topupPayment = { ...PAYMENT, amountMinor: 2500 };

  beforeEach(async () => {
    sessions = { findById: vi.fn(), markFailed: vi.fn() };
    customers = { ensureForUser: vi.fn().mockResolvedValue({ id: 'bc-1' }) };
    lifecycle = {
      activateFromVerifiedPayment: vi.fn(),
      activatePlanChangeFromVerifiedPayment: vi.fn(),
    };
    creditTopups = {
      activateFromVerifiedPayment: vi.fn().mockResolvedValue({
        paymentTransactionId: 'tx-topup',
        invoiceNumber: 'CLAW-00000003',
        outboxEventId: 'evt-1',
      }),
    };
    service = new PaymentActivationService(
      sessions as unknown as CheckoutSessionRepository,
      customers as unknown as BillingCustomerRepository,
      lifecycle as unknown as SubscriptionLifecycleService,
      creditTopups as unknown as CreditTopupLifecycleService,
      await createLoadedSettingsReader(),
      { findActiveByUserId: () => Promise.resolve(null) } as never,
      {} as never,
      { compensate: vi.fn() } as never,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('grants credit and creates NO subscription', async () => {
    sessions.findById.mockResolvedValue(topupSession());

    await expect(service.activate(topupPayment)).resolves.toBeNull();

    expect(lifecycle.activateFromVerifiedPayment).not.toHaveBeenCalled();
    expect(lifecycle.activatePlanChangeFromVerifiedPayment).not.toHaveBeenCalled();
    expect(creditTopups.activateFromVerifiedPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentVerified: true,
        userId: 'user-1',
        packageId: 'pkg-25',
        packageVersionId: 'cpv-9',
        creditMicroUsd: 15_000_000n,
      }),
    );
  });

  it('takes the credit from the session, never from the gateway payload', async () => {
    sessions.findById.mockResolvedValue(topupSession());

    // A payload naming a larger amount is refused outright below; here the
    // point is that nothing in the payload can influence the credit figure.
    await service.activate(topupPayment);

    expect(creditTopups.activateFromVerifiedPayment).toHaveBeenCalledWith(
      expect.objectContaining({ creditMicroUsd: 15_000_000n, baseAmountMinor: 2500 }),
    );
  });

  it('grants credit exactly ONCE for a redelivered webhook', async () => {
    sessions.findById.mockResolvedValueOnce(topupSession());
    // The second delivery finds the session already completed by the first.
    sessions.findById.mockResolvedValueOnce(
      topupSession({ status: CheckoutSessionStatus.COMPLETED }),
    );

    await service.activate(topupPayment);
    await service.activate(topupPayment);

    expect(creditTopups.activateFromVerifiedPayment).toHaveBeenCalledTimes(1);
  });

  it('still enforces the amount check on a top-up', async () => {
    sessions.findById.mockResolvedValue(topupSession());

    await expect(service.activate({ ...topupPayment, amountMinor: 1 })).rejects.toMatchObject({
      code: BillingErrorCode.PAYMENT_AMOUNT_MISMATCH,
    });
    expect(creditTopups.activateFromVerifiedPayment).not.toHaveBeenCalled();
    expect(sessions.markFailed).toHaveBeenCalledWith(
      'cs-1',
      BillingErrorCode.PAYMENT_AMOUNT_MISMATCH,
    );
  });

  it('still enforces the currency check on a top-up', async () => {
    sessions.findById.mockResolvedValue(topupSession());

    await expect(service.activate({ ...topupPayment, currency: 'EGP' })).rejects.toMatchObject({
      code: BillingErrorCode.PAYMENT_AMOUNT_MISMATCH,
    });
    expect(creditTopups.activateFromVerifiedPayment).not.toHaveBeenCalled();
  });

  it('refuses a CREDIT_TOPUP session with no package binding', async () => {
    // The database CHECK makes this row unstorable; the guard is what stops a
    // drifted row from being treated as a purchase of an unknown amount.
    sessions.findById.mockResolvedValue(
      topupSession({ creditPackageId: null, creditPackageVersionId: null, creditMicroUsd: null }),
    );

    await expect(service.activate(topupPayment)).rejects.toMatchObject({
      code: BillingErrorCode.PAYMENT_REFERENCE_MISMATCH,
    });
    expect(creditTopups.activateFromVerifiedPayment).not.toHaveBeenCalled();
  });

  it.each([
    ['an unknown Paymob transaction', 'PAYMOB', null, 1],
    ['the Paymob transaction already recorded', 'PAYMOB', { id: 'charge-1' }, 0],
    ['a PayPal replay', 'PAYPAL', null, 0],
  ])('on a completed checkout, %s', async (_name, gateway, known, refunds) => {
    const compensate = vi.fn();
    const completed = new PaymentActivationService(
      sessions as unknown as CheckoutSessionRepository,
      customers as unknown as BillingCustomerRepository,
      lifecycle as unknown as SubscriptionLifecycleService,
      creditTopups as unknown as CreditTopupLifecycleService,
      await createLoadedSettingsReader(),
      {} as never,
      { findByProviderTransactionId: vi.fn().mockResolvedValue(known) } as never,
      { compensate } as never,
    );
    sessions.findById.mockResolvedValue(
      makeSession({ status: CheckoutSessionStatus.COMPLETED, gateway }),
    );

    await completed.activate(PAYMENT);

    expect(compensate).toHaveBeenCalledTimes(refunds);
  });
});
