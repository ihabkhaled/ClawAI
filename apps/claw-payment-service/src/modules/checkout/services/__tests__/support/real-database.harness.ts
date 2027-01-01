import { randomUUID } from 'node:crypto';
import { type Mock, vi } from 'vitest';
import {
  BillingGateway,
  BillingInterval,
  CheckoutSessionStatus,
  SubscriptionStatus,
} from '@claw/shared-types';
import { requireRow } from '@claw/shared-utilities';

import {
  type CheckoutSessionCreateInput,
  CheckoutSessionPurpose,
  type SubscriptionCreateInput,
} from '../../../../../generated/prisma';
import { createPrismaDatabase, type PrismaDatabase } from '../../../../../generated/prisma/client';
import { CheckoutSessionRepository } from '../../../../billing/repositories/checkout-session.repository';
import { InvoiceWriteRepository } from '../../../../billing/repositories/invoice-write.repository';
import { PaymentTransactionRepository } from '../../../../billing/repositories/payment-transaction.repository';
import { BillingRecordService } from '../../../../billing/services/billing-record.service';
import { CreditTopupLifecycleService } from '../../../../billing/services/credit-topup-lifecycle.service';
import { SubscriptionLifecycleService } from '../../../../billing/services/subscription-lifecycle.service';
import { RefundManager } from '../../../../refunds/managers/refund.manager';
import { OutboxRepository } from '../../../../outbox/repositories/outbox.repository';
import { RefundRepository } from '../../../../refunds/repositories/refund.repository';
import { PaymentCompensationService } from '../../../../refunds/services/payment-compensation.service';
import { RefundCompletionService } from '../../../../refunds/services/refund-completion.service';
import { TopupRefundCapService } from '../../../../refunds/services/topup-refund-cap.service';
import { RefundQueryService } from '../../../../refunds/services/refund-query.service';
import { RefundWebhookService } from '../../../../refunds/services/refund-webhook.service';
import { SubscriptionRepository } from '../../../../subscriptions/repositories/subscription.repository';
import { ScheduledDowngradeService } from '../../../../subscriptions/services/scheduled-downgrade.service';
import { createLoadedSettingsReader } from '../../../../tunable-settings/__tests__/support/settings-reader.helper';
import { BillingCustomerRepository } from '../../../../webhooks/repositories/billing-customer.repository';
import { WebhookEventRepository } from '../../../../webhooks/repositories/webhook-event.repository';
import { PaymentActivationService } from '../../../../webhooks/services/payment-activation.service';
import { PaymentReversalService } from '../../../../webhooks/services/payment-reversal.service';
import { PaypalWebhookService } from '../../../../webhooks/services/paypal-webhook.service';
import { PaymobCheckoutCompletionService } from '../../paymob-checkout-completion.service';
import { PaypalCheckoutCompletionService } from '../../paypal-checkout-completion.service';

// The real services, repositories and migrations over a THROWAWAY PostgreSQL. Gateways are mocks.
export const DAY_MS = 86_400_000;
export const PRICE_MINOR = 1999;

export async function buildRealWorld(url: string): Promise<RealWorld> {
  const prisma = createPrismaDatabase(url, { poolOptions: { max: 20 } });
  const db = prisma as never;
  const settings = await createLoadedSettingsReader();
  const paypal = {
    captureOrder: vi.fn(),
    getOrder: vi.fn(),
    verifyWebhookSignature: vi.fn().mockResolvedValue(true),
    refundCapture: vi.fn(async () => ({ refundId: `ref-${randomUUID()}`, status: 'COMPLETED' })),
  };
  const paymob = {
    fetchTransactionByReference: vi.fn(),
    readRefundState: vi.fn(),
    refund: vi.fn(async () => ({ refundId: `ref-${randomUUID()}` })),
  };
  const wallet = {
    read: vi.fn(async () => ({ purchasedMicroUsd: 1e12, availableMicroUsd: 1e12 })),
  };
  const sessions = new CheckoutSessionRepository(db);
  const subscriptions = new SubscriptionRepository(db);
  const transactions = new PaymentTransactionRepository(db);
  const records = new BillingRecordService(transactions, new InvoiceWriteRepository());
  const outbox = new OutboxRepository(db);
  const refunds = new RefundRepository(db, settings);
  const creditTopups = new CreditTopupLifecycleService(db, outbox, records);
  const completion = new RefundCompletionService(db, refunds, records, outbox, creditTopups);
  const compensation = new PaymentCompensationService(
    refunds,
    paypal as never,
    paymob as never,
    completion,
  );
  const lifecycle = new SubscriptionLifecycleService(db, outbox, records, settings);
  const activation = new PaymentActivationService(
    sessions,
    new BillingCustomerRepository(db),
    lifecycle,
    creditTopups,
    settings,
    subscriptions,
    transactions,
    compensation,
  );
  const reversals = new PaymentReversalService(
    lifecycle,
    new RefundWebhookService(refunds, completion),
    creditTopups,
    transactions,
  );
  return {
    prisma,
    wallet,
    paypal,
    paymob,
    refunds,
    subscriptions,
    lifecycle,
    activation,
    reversals,
    compensation,
    refundQueries: new RefundQueryService(refunds),
    refundManager: new RefundManager(
      refunds,
      paypal as never,
      paymob as never,
      completion,
      new TopupRefundCapService(db, refunds, wallet as never, settings),
    ),
    downgrades: new ScheduledDowngradeService(db, outbox),
    paypalReturn: new PaypalCheckoutCompletionService(
      sessions,
      paypal as never,
      activation,
      compensation,
      subscriptions,
    ),
    paymobReturn: new PaymobCheckoutCompletionService(
      sessions,
      paymob as never,
      activation,
      compensation,
    ),
    paypalWebhook: new PaypalWebhookService(
      paypal as never,
      new WebhookEventRepository(db),
      sessions,
      activation,
      reversals,
      transactions,
      subscriptions,
      lifecycle,
      compensation,
    ),
  };
}

export type RealWorld = {
  prisma: PrismaDatabase;
  wallet: { read: Mock };
  paypal: {
    captureOrder: Mock;
    getOrder: Mock;
    verifyWebhookSignature: Mock;
    refundCapture: Mock;
  };
  paymob: { fetchTransactionByReference: Mock; readRefundState: Mock; refund: Mock };
  refunds: RefundRepository;
  subscriptions: SubscriptionRepository;
  lifecycle: SubscriptionLifecycleService;
  activation: PaymentActivationService;
  reversals: PaymentReversalService;
  compensation: PaymentCompensationService;
  refundQueries: RefundQueryService;
  refundManager: RefundManager;
  downgrades: ScheduledDowngradeService;
  paypalReturn: PaypalCheckoutCompletionService;
  paymobReturn: PaymobCheckoutCompletionService;
  paypalWebhook: PaypalWebhookService;
};

export const must = async <Row>(found: Promise<Row | null>): Promise<Row> =>
  requireRow(await found, 'fixture');

export const newUser = (): string => `race-${randomUUID()}`;

export async function insertSession(
  world: RealWorld,
  userId: string,
  overrides: Partial<CheckoutSessionCreateInput> = {},
): Promise<{ id: string; orderId: string }> {
  const orderId = `order-${randomUUID()}`;
  const row = await world.prisma.orm.public.CheckoutSession.create({
    userId,
    billingEmail: 'buyer@example.com',
    purpose: CheckoutSessionPurpose.NEW_SUBSCRIPTION,
    status: CheckoutSessionStatus.AWAITING_PAYMENT,
    gateway: BillingGateway.PAYPAL,
    planId: 'plan-pro',
    planSlug: 'pro',
    planPriceVersionId: 'ppv-1',
    billingInterval: BillingInterval.MONTHLY,
    baseAmountMinor: PRICE_MINOR,
    baseCurrency: 'USD',
    chargeAmountMinor: PRICE_MINOR,
    chargeCurrency: 'USD',
    providerOrderId: orderId,
    idempotencyKey: `idem-${randomUUID()}`,
    stateNonce: 'nonce',
    expiresAt: new Date(Date.now() + DAY_MS),
    ...overrides,
  });
  return { id: row.id, orderId };
}

export async function insertTopupSession(
  world: RealWorld,
  userId: string,
): Promise<{ id: string; orderId: string }> {
  return insertSession(world, userId, {
    purpose: CheckoutSessionPurpose.CREDIT_TOPUP,
    planId: null,
    planSlug: null,
    planPriceVersionId: null,
    billingInterval: null,
    creditPackageId: 'pack-1',
    creditPackageVersionId: 'pack-v1',
    creditMicroUsd: 5_000_000n,
  });
}

export async function insertSubscription(
  world: RealWorld,
  userId: string,
  overrides: Partial<SubscriptionCreateInput> = {},
): Promise<string> {
  const customer = await world.prisma.orm.public.BillingCustomer.upsert({
    conflictOn: ['userId', 'gateway'],
    update: {},
    create: { userId, gateway: BillingGateway.PAYPAL },
  });
  const row = await world.prisma.orm.public.Subscription.create({
    userId,
    billingCustomerId: customer.id,
    planId: 'plan-max',
    planSlug: 'max',
    planPriceVersionId: 'ppv-max',
    gateway: BillingGateway.PAYPAL,
    status: SubscriptionStatus.ACTIVE,
    billingInterval: BillingInterval.MONTHLY,
    currency: 'USD',
    amountMinor: 4999,
    currentPeriodStart: new Date(Date.now() - 31 * DAY_MS),
    currentPeriodEnd: new Date(Date.now() - DAY_MS),
    entitlementValidUntil: new Date(Date.now() + 2 * DAY_MS),
    uniqueActiveKey: userId,
    ...overrides,
  });
  return row.id;
}

export const payment = (
  sessionId: string,
  transactionId: string,
): {
  checkoutSessionId: string;
  providerTransactionId: string;
  amountMinor: number;
  currency: string;
  correlationId: string;
} => ({
  checkoutSessionId: sessionId,
  providerTransactionId: transactionId,
  amountMinor: PRICE_MINOR,
  currency: 'USD',
  correlationId: `corr-${transactionId}`,
});

export const captured = (captureId: string): Record<string, unknown> => ({
  verified: true,
  captureId,
  amountMinor: PRICE_MINOR,
  currency: 'USD',
  mismatchReason: null,
});
