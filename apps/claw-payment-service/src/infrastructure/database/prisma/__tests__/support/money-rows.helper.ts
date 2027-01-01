import { randomUUID } from 'node:crypto';
import {
  BillingGateway,
  BillingInterval,
  PaymentTransactionStatus,
  PaymentTransactionType,
  SubscriptionStatus,
} from '@claw/shared-types';

import {
  type PaymentTransaction,
  type PaymentTransactionCreateInput,
  type Refund,
  type RefundCreateInput,
  RefundStatus,
  type Subscription,
  type SubscriptionCreateInput,
} from '../../../../../generated/prisma';
import { type PrismaService } from '../../prisma.service';

// Made-up rows for the repository specs. Every id is new, so specs can share one database.
export const uid = (prefix: string): string => `${prefix}-${randomUUID()}`;

export async function customerRow(prisma: PrismaService, userId: string): Promise<string> {
  const row = await prisma.orm.public.BillingCustomer.create({
    userId,
    gateway: BillingGateway.PAYPAL,
  });
  return row.id;
}

export async function subscriptionRow(
  prisma: PrismaService,
  overrides: Partial<SubscriptionCreateInput> = {},
): Promise<Subscription> {
  const userId = overrides.userId ?? uid('user');
  return prisma.orm.public.Subscription.create({
    userId,
    billingCustomerId: overrides.billingCustomerId ?? (await customerRow(prisma, uid('customer'))),
    planId: 'plan-pro',
    planSlug: 'pro',
    planPriceVersionId: 'ppv-1',
    gateway: BillingGateway.PAYPAL,
    status: SubscriptionStatus.ACTIVE,
    billingInterval: BillingInterval.MONTHLY,
    currency: 'USD',
    amountMinor: 1999,
    currentPeriodStart: new Date('2026-01-01T00:00:00.000Z'),
    currentPeriodEnd: new Date('2026-02-01T00:00:00.000Z'),
    entitlementValidUntil: new Date('2026-02-01T00:00:00.000Z'),
    ...overrides,
  });
}

export function chargeRow(
  prisma: PrismaService,
  overrides: Partial<PaymentTransactionCreateInput> = {},
): Promise<PaymentTransaction> {
  return prisma.orm.public.PaymentTransaction.create({
    userId: uid('user'),
    gateway: BillingGateway.PAYPAL,
    type: PaymentTransactionType.CHARGE,
    status: PaymentTransactionStatus.CAPTURED,
    amountMinor: 1999,
    currency: 'USD',
    providerTransactionId: uid('ptx'),
    idempotencyKey: uid('idem'),
    capturedAt: new Date(),
    ...overrides,
  });
}

export function refundRow(
  prisma: PrismaService,
  charge: PaymentTransaction,
  overrides: Partial<RefundCreateInput> = {},
): Promise<Refund> {
  return prisma.orm.public.Refund.create({
    paymentTransactionId: charge.id,
    userId: charge.userId,
    requestedByUserId: uid('admin'),
    gateway: charge.gateway,
    status: RefundStatus.PENDING,
    amountMinor: 500,
    currency: 'USD',
    providerAmountMinor: 500,
    providerCurrency: 'USD',
    idempotencyKey: uid('idem'),
    providerIdempotencyKey: uid('pidem'),
    reason: 'made up',
    // The table refuses a finished refund without the gateway's answer.
    ...(overrides.status === RefundStatus.SUCCEEDED
      ? { providerRefundId: uid('ref'), completedAt: new Date() }
      : {}),
    ...overrides,
  });
}
