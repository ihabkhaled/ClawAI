import { type Mock, vi } from 'vitest';
import { type CachedSettingsReader } from '@claw/shared-settings';
import { EventPattern, PaymentTransactionType, SubscriptionStatus } from '@claw/shared-types';

import type { OutboxRepository } from '../../../outbox/repositories/outbox.repository';
import {
  createLoadedSettingsReader,
  createSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import type { BillingRecordService } from '../billing-record.service';
import { SubscriptionLifecycleService } from '../subscription-lifecycle.service';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

describe('SubscriptionLifecycleService grace expiry', () => {
  let updateMany: Mock;
  let outbox: { enqueue: Mock };
  let service: SubscriptionLifecycleService;

  beforeEach(async () => {
    updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const prisma = {
      $transaction: vi.fn(
        async (callback: (tx: { subscription: { updateMany: Mock } }) => Promise<unknown>) =>
          callback({ subscription: { updateMany } }),
      ),
    };
    outbox = { enqueue: vi.fn() };
    service = new SubscriptionLifecycleService(
      prismaDouble(prisma),
      outbox as unknown as OutboxRepository,
      {} as BillingRecordService,
      await createLoadedSettingsReader(),
    );
  });

  it('expires only the exact past-due version at the inclusive deadline', async () => {
    const deadline = new Date('2026-07-26T12:00:00.000Z');

    await expect(
      service.expirePastDueIfVersionMatches(
        'subscription-1',
        'user-1',
        3,
        deadline,
        deadline,
        'run-1',
      ),
    ).resolves.toBe(true);

    expect(updateMany).toHaveBeenCalledWith({
      where: {
        id: 'subscription-1',
        status: SubscriptionStatus.PAST_DUE,
        version: 3,
        gracePeriodEndsAt: deadline,
        AND: [{ gracePeriodEndsAt: { lte: deadline } }],
      },
      data: {
        status: SubscriptionStatus.EXPIRED,
        uniqueActiveKey: null,
        version: { increment: 1 },
      },
    });
    expect(outbox.enqueue).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ pattern: EventPattern.BILLING_SUBSCRIPTION_EXPIRED }),
    );
  });

  it('is a no-op when another lock owner already moved the version', async () => {
    updateMany.mockResolvedValueOnce({ count: 0 });

    await expect(
      service.expirePastDueIfVersionMatches(
        'subscription-1',
        'user-1',
        3,
        new Date('2026-07-26T12:00:00.000Z'),
        new Date('2026-07-26T12:00:01.000Z'),
        'run-1',
      ),
    ).resolves.toBe(false);
    expect(outbox.enqueue).not.toHaveBeenCalled();
  });

  it('expires only the exact active entitlement window and releases the active key', async () => {
    const deadline = new Date('2026-07-26T12:00:00.000Z');

    await expect(
      service.expireLapsedIfVersionMatches(
        'subscription-1',
        'user-1',
        4,
        deadline,
        deadline,
        'run-lapsed',
      ),
    ).resolves.toBe(true);

    expect(updateMany).toHaveBeenCalledWith({
      where: {
        id: 'subscription-1',
        version: 4,
        uniqueActiveKey: 'user-1',
        entitlementValidUntil: deadline,
        AND: [{ entitlementValidUntil: { lte: deadline } }],
      },
      data: {
        status: SubscriptionStatus.EXPIRED,
        uniqueActiveKey: null,
        version: { increment: 1 },
      },
    });
  });
});

describe('SubscriptionLifecycleService markPastDue grace window', () => {
  const NOW = Date.parse('2026-12-12T10:00:00.000Z');
  const DEFAULT_GRACE_MS = 259_200_000;
  let updateMany: Mock;
  let outbox: { enqueue: Mock };

  const build = (settings: CachedSettingsReader): SubscriptionLifecycleService => {
    const prisma = {
      $transaction: vi.fn(
        async (callback: (tx: { subscription: { updateMany: Mock } }) => unknown) =>
          callback({ subscription: { updateMany } }),
      ),
    };
    return new SubscriptionLifecycleService(
      prismaDouble(prisma),
      outbox as unknown as OutboxRepository,
      {} as BillingRecordService,
      settings,
    );
  };

  const storedDeadline = (call = 0): Date => {
    const args = updateMany.mock.calls[call]?.[0] as { data: { gracePeriodEndsAt: Date } };
    return args.data.gracePeriodEndsAt;
  };

  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    updateMany = vi.fn().mockResolvedValue({ count: 1 });
    outbox = { enqueue: vi.fn() };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('stores gracePeriodEndsAt as now plus the 3 day default', async () => {
    const service = build(await createLoadedSettingsReader());

    await service.markPastDue('subscription-1', 'user-1', 'run-1');

    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 'subscription-1' }),
        data: expect.objectContaining({
          status: SubscriptionStatus.PAST_DUE,
          gracePeriodEndsAt: new Date(NOW + DEFAULT_GRACE_MS),
        }),
      }),
    );
  });

  it('stores gracePeriodEndsAt as now plus the setting', async () => {
    const service = build(
      await createLoadedSettingsReader(async () => [
        storedRow('payment.billingGracePeriodMs', '86400000'),
      ]),
    );

    await service.markPastDue('subscription-1', 'user-1', 'run-1');

    expect(storedDeadline()).toEqual(new Date(NOW + 86_400_000));
  });

  it('with grace 0 the deadline is now, so the sweep may expire it at once', async () => {
    const service = build(
      await createLoadedSettingsReader(async () => [
        storedRow('payment.billingGracePeriodMs', '0'),
      ]),
    );

    await service.markPastDue('subscription-1', 'user-1', 'run-1');

    expect(storedDeadline()).toEqual(new Date(NOW));
  });

  it('a later change applies to the next failed renewal and never touches a row already written', async () => {
    let rows = [storedRow('payment.billingGracePeriodMs', '3600000')];
    const reader = await createLoadedSettingsReader(async () => rows);
    const service = build(reader);

    await service.markPastDue('subscription-1', 'user-1', 'run-1');
    const firstDeadline = storedDeadline(0);
    const firstDeadlineMs = firstDeadline.getTime();

    rows = [storedRow('payment.billingGracePeriodMs', '172800000', 2)];
    await reader.refresh();
    await service.markPastDue('subscription-2', 'user-2', 'run-2');

    expect(firstDeadline.getTime()).toBe(firstDeadlineMs);
    expect(firstDeadlineMs).toBe(NOW + 3_600_000);
    expect(storedDeadline(1)).toEqual(new Date(NOW + 172_800_000));
    // The retune wrote nothing by itself: one update per failed renewal, each on its own subscription.
    expect(
      updateMany.mock.calls.map((call) => (call[0] as { where: { id: string } }).where.id),
    ).toEqual(['subscription-1', 'subscription-2']);
  });

  it('falls to the 3 day default and never throws when the registry is unreadable', async () => {
    const reader = createSettingsReader(async () => {
      throw new Error('settings table unreachable');
    });
    const service = build(reader);

    await expect(service.markPastDue('subscription-1', 'user-1', 'run-1')).resolves.toBeUndefined();
    await reader.refresh();
    await expect(service.markPastDue('subscription-2', 'user-2', 'run-2')).resolves.toBeUndefined();

    expect(storedDeadline(0)).toEqual(new Date(NOW + DEFAULT_GRACE_MS));
    expect(storedDeadline(1)).toEqual(new Date(NOW + DEFAULT_GRACE_MS));
  });

  // KNOWN MISMATCH, pinned as it is today and NOT changed here: the PAST_DUE event tells auth that
  // entitlementValidUntil is the end of grace (now + grace), while the subscription row keeps its own
  // entitlementValidUntil (old period end + the grace it was granted at activation) because this update does not
  // write that column. The two agree only by coincidence of timing. Whoever fixes it must change this test on purpose.
  it('publishes entitlementValidUntil = gracePeriodEndsAt while the row keeps its own entitlementValidUntil', async () => {
    const service = build(
      await createLoadedSettingsReader(async () => [
        storedRow('payment.billingGracePeriodMs', '7200000'),
      ]),
    );

    await service.markPastDue('subscription-1', 'user-1', 'run-1');

    const deadline = new Date(NOW + 7_200_000);
    expect(outbox.enqueue).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        pattern: EventPattern.BILLING_SUBSCRIPTION_PAST_DUE,
        payloadJson: expect.objectContaining({ entitlementValidUntil: deadline.toISOString() }),
      }),
    );
    const { data } = updateMany.mock.calls[0]?.[0] as { data: Record<string, unknown> };
    expect(data['gracePeriodEndsAt']).toEqual(deadline);
    expect(Object.keys(data)).not.toContain('entitlementValidUntil');
  });
});

describe('SubscriptionLifecycleService paid plan change activation', () => {
  it('updates the active subscription and clears its retirement schedule atomically', async () => {
    const source = {
      id: 'subscription-1',
      userId: 'user-1',
      planId: 'plan-old',
      planSlug: 'old',
      planPriceVersionId: 'price-old',
      status: SubscriptionStatus.ACTIVE,
      version: 7,
      uniqueActiveKey: 'user-1',
      currentPeriodStart: new Date('2026-08-01T00:00:00.000Z'),
      currentPeriodEnd: new Date('2026-09-01T00:00:00.000Z'),
      entitlementValidUntil: new Date('2026-09-04T00:00:00.000Z'),
    };
    const subscription = {
      create: vi.fn(),
      findUnique: vi.fn().mockResolvedValue(source),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    };
    const checkoutSession = {
      update: vi.fn().mockResolvedValue({ id: 'session-1' }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    };
    const prorationQuote = {
      findUnique: vi.fn().mockResolvedValue({
        id: 'quote-1',
        userId: 'user-1',
        subscriptionId: 'subscription-1',
        currentPlanId: 'plan-old',
        currentPlanPriceVersionId: 'price-old',
        targetPlanId: 'plan-new',
        targetPlanSlug: 'new',
        targetPlanPriceVersionId: 'price-new',
        targetAmountMinor: 3000,
        targetBillingInterval: 'MONTHLY',
        currency: 'USD',
        amountDueMinor: 500,
        status: 'CONSUMED',
        isScheduledForPeriodEnd: false,
      }),
    };
    const tx = { subscription, checkoutSession, prorationQuote };
    const prisma = {
      $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) =>
        callback(tx),
      ),
    };
    const outbox = { enqueue: vi.fn() };
    const records = {
      recordCharge: vi.fn().mockResolvedValue({
        transactionId: 'transaction-1',
        invoiceNumber: 'CLAW-00000001',
      }),
    };
    const db = prismaDouble(prisma);
    // A write must get the transaction's own client, never the service's.
    const inTransaction = (): unknown => expect.toSatisfy((session: unknown) => session !== db);
    const service = new SubscriptionLifecycleService(
      db,
      outbox as unknown as OutboxRepository,
      records as unknown as BillingRecordService,
      await createLoadedSettingsReader(),
    );
    const input = {
      paymentVerified: true,
      userId: 'user-1',
      invoiceRecipientEmail: 'buyer@example.com',
      billingCustomerId: 'customer-1',
      checkoutSessionId: 'session-1',
      planId: 'plan-new',
      planSlug: 'new',
      planPriceVersionId: 'price-new',
      gateway: 'PAYPAL',
      billingInterval: 'MONTHLY',
      baseCurrency: 'USD',
      baseAmountMinor: 500,
      periodStartMs: Date.parse('2026-08-15T00:00:00.000Z'),
      periodEndMs: Date.parse('2026-09-15T00:00:00.000Z'),
      entitlementValidUntilMs: Date.parse('2026-09-18T00:00:00.000Z'),
      encryptedGatewaySubscriptionId: null,
      gatewaySubscriptionLookupHash: null,
      correlationId: 'webhook-1',
      providerTransactionId: 'capture-1',
      providerOrderId: 'order-1',
      providerAmountMinor: 500,
      providerCurrency: 'USD',
      existingSubscriptionId: 'subscription-1',
      prorationQuoteId: 'quote-1',
    };

    await service.activatePlanChangeFromVerifiedPayment(input);

    expect(subscription.create).not.toHaveBeenCalled();
    expect(subscription.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'subscription-1',
        userId: 'user-1',
        planId: 'plan-old',
        planPriceVersionId: 'price-old',
        uniqueActiveKey: 'user-1',
        version: 7,
      },
      data: expect.objectContaining({
        planId: 'plan-new',
        planSlug: 'new',
        planPriceVersionId: 'price-new',
        amountMinor: 3000,
        scheduledPlanId: null,
        scheduledPlanSlug: null,
        scheduledPlanPriceVersionId: null,
        scheduledAmountMinor: null,
        scheduledBillingInterval: null,
        scheduledEffectiveAt: null,
        scheduledChangeReason: null,
        version: { increment: 1 },
      }),
    });
    expect(records.recordCharge).toHaveBeenCalledWith(
      inTransaction(),
      expect.objectContaining({
        subscriptionId: 'subscription-1',
        type: PaymentTransactionType.PRORATION_CHARGE,
        amountMinor: 500,
        periodStart: source.currentPeriodStart,
        periodEnd: source.currentPeriodEnd,
      }),
    );
    expect(outbox.enqueue).toHaveBeenCalledWith(
      inTransaction(),
      expect.objectContaining({ pattern: EventPattern.BILLING_SUBSCRIPTION_UPGRADED }),
    );
  });
});
