// Auth counts plan credit and the money limit from the payment day, so the three subscription events
// carry the paid period of the row, without the grace time.
import path from 'node:path';
import { type Mock, vi } from 'vitest';
import {
  BillingGateway,
  BillingInterval,
  ProrationQuoteStatus,
  SubscriptionStatus,
} from '@claw/shared-types';

import { createLoadedSettingsReader } from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { SubscriptionLifecycleService } from '../subscription-lifecycle.service';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const at = (iso: string): number => Date.parse(iso);

const activation = (periodStart: string, periodEnd: string, interval: BillingInterval) => ({
  paymentVerified: true,
  checkoutSessionId: 'session-1',
  userId: 'user-1',
  invoiceRecipientEmail: 'buyer@example.com',
  billingCustomerId: 'customer-1',
  planId: 'plan-pro',
  planSlug: 'pro',
  planPriceVersionId: 'ppv-1',
  gateway: BillingGateway.PAYPAL,
  billingInterval: interval,
  baseCurrency: 'USD',
  baseAmountMinor: 1999,
  providerCurrency: 'USD',
  providerAmountMinor: 1999,
  providerTransactionId: 'capture-1',
  providerOrderId: 'order-1',
  periodStartMs: at(periodStart),
  periodEndMs: at(periodEnd),
  // Three days of grace after the paid period.
  entitlementValidUntilMs: at(periodEnd) + 259_200_000,
  encryptedGatewaySubscriptionId: null,
  gatewaySubscriptionLookupHash: null,
  correlationId: 'corr-1',
});

describe('paid period on subscription events', () => {
  let subscription: { create: Mock; updateMany: Mock; findUnique: Mock };
  let outbox: { enqueue: Mock };
  let tx: Record<string, unknown>;
  let service: SubscriptionLifecycleService;

  beforeEach(async () => {
    subscription = {
      create: vi.fn().mockResolvedValue({ id: 'sub-1' }),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      findUnique: vi.fn().mockResolvedValue(null),
    };
    tx = {
      subscription,
      checkoutSession: {
        update: vi.fn().mockResolvedValue({ id: 'session-1' }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    };
    outbox = { enqueue: vi.fn() };
    service = new SubscriptionLifecycleService(
      prismaDouble({ $transaction: (run: (client: unknown) => unknown) => run(tx) }),
      outbox as never,
      {
        recordCharge: vi.fn().mockResolvedValue({ transactionId: 't', invoiceNumber: 'i' }),
      } as never,
      await createLoadedSettingsReader(),
    );
  });

  const sentPayload = (): Record<string, unknown> =>
    (outbox.enqueue.mock.calls[0]?.[1] as { payloadJson: Record<string, unknown> }).payloadJson;

  it.each([
    ['a first purchase', 0, '2026-03-10T08:30:00.000Z', '2026-04-10T08:30:00.000Z'],
    ['a renewal after the period ended', 1, '2026-04-11T00:00:00.000Z', '2026-05-11T00:00:00.000Z'],
  ])('%s carries the period written on the row', async (_name, replaced, start, end) => {
    subscription.updateMany.mockResolvedValue({ count: replaced });

    await service.activateFromVerifiedPayment(activation(start, end, BillingInterval.MONTHLY));

    const written = subscription.create.mock.calls[0]?.[0] as {
      data: { currentPeriodStart: Date; currentPeriodEnd: Date };
    };
    expect(sentPayload()).toMatchObject({
      paidPeriodStart: written.data.currentPeriodStart.toISOString(),
      paidPeriodEnd: written.data.currentPeriodEnd.toISOString(),
    });
    expect(sentPayload()).toMatchObject({ paidPeriodStart: start, paidPeriodEnd: end });
    expect(sentPayload()['entitlementValidUntil']).not.toBe(end);
  });

  // The two consumers, each with its own schema file: an added field must be dropped, not refused.
  it.each([
    [
      'claw-auth-service/src/modules/entitlements/schemas/billing-event.schema.ts',
      'billingEventSchema',
    ],
    [
      'claw-audit-service/src/modules/audits/schemas/billing-audit-event.schema.ts',
      'billingAuditEventSchema',
    ],
  ])('is accepted by %s', async (file, exportName) => {
    await service.activateFromVerifiedPayment(
      activation('2026-03-10T08:30:00.000Z', '2026-04-10T08:30:00.000Z', BillingInterval.MONTHLY),
    );
    const module = (await import(
      /* @vite-ignore */ path.resolve(__dirname, '../../../../../..', file)
    )) as Record<string, { safeParse: (value: unknown) => { success: boolean } }>;
    // As the outbox publisher sends it: the envelope fields plus the payload.
    const sent = { eventId: 'evt-1', ...sentPayload() };

    expect(sent).toHaveProperty('paidPeriodStart');
    expect(module[exportName]?.safeParse(sent).success).toBe(true);
  });

  it('a yearly purchase carries the whole year', async () => {
    const start = '2026-03-10T08:30:00.000Z';
    const end = '2027-03-10T08:30:00.000Z';

    await service.activateFromVerifiedPayment(activation(start, end, BillingInterval.YEARLY));

    expect(sentPayload()).toMatchObject({ paidPeriodStart: start, paidPeriodEnd: end });
  });

  it('an upgrade in the middle keeps the period already paid for', async () => {
    const row = {
      id: 'sub-1',
      userId: 'user-1',
      uniqueActiveKey: 'user-1',
      status: SubscriptionStatus.ACTIVE,
      planId: 'plan-starter',
      planSlug: 'starter',
      planPriceVersionId: 'ppv-0',
      version: 1,
      currentPeriodStart: new Date('2026-03-10T08:30:00.000Z'),
      currentPeriodEnd: new Date('2026-04-10T08:30:00.000Z'),
      entitlementValidUntil: new Date('2026-04-13T08:30:00.000Z'),
    };
    subscription.findUnique.mockResolvedValue(row);
    subscription.updateMany.mockResolvedValue({ count: 1 });
    tx['prorationQuote'] = {
      findUnique: vi.fn().mockResolvedValue({
        status: ProrationQuoteStatus.CONSUMED,
        isScheduledForPeriodEnd: false,
        userId: 'user-1',
        subscriptionId: 'sub-1',
        currentPlanId: 'plan-starter',
        currentPlanPriceVersionId: 'ppv-0',
        targetPlanId: 'plan-pro',
        targetPlanSlug: 'pro',
        targetPlanPriceVersionId: 'ppv-1',
        targetBillingInterval: BillingInterval.MONTHLY,
        targetAmountMinor: 1999,
        currency: 'USD',
        amountDueMinor: 1999,
      }),
    };

    await service.activatePlanChangeFromVerifiedPayment({
      ...activation(
        '2026-03-20T00:00:00.000Z',
        '2026-04-20T00:00:00.000Z',
        BillingInterval.MONTHLY,
      ),
      existingSubscriptionId: 'sub-1',
      prorationQuoteId: 'quote-1',
    });

    expect(sentPayload()).toMatchObject({
      paidPeriodStart: '2026-03-10T08:30:00.000Z',
      paidPeriodEnd: '2026-04-10T08:30:00.000Z',
    });
  });
});
