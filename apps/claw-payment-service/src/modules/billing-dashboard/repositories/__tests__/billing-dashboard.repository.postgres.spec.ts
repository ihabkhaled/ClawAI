import {
  PaymentTransactionStatus,
  PaymentTransactionType,
  SubscriptionStatus,
} from '@claw/shared-types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  chargeRow,
  subscriptionRow,
  uid,
} from '../../../../infrastructure/database/prisma/__tests__/support/money-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { BillingDashboardRepository } from '../billing-dashboard.repository';

// No other spec writes rows this late, so the date windows below hold only these rows.
const FUTURE = new Date('3500-01-01T00:00:00.000Z');

describe.skipIf(!specDatabaseUrl)('BillingDashboardRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let repository: BillingDashboardRepository;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new BillingDashboardRepository(prisma);
  });

  afterAll(async () => close());

  it('sums money per currency, type and status, leaving out what did not move', async () => {
    const currency = uid('CUR');
    const row = (
      type: PaymentTransactionType,
      status: PaymentTransactionStatus,
      amountMinor: number,
      createdAt = new Date(),
    ): ReturnType<typeof chargeRow> =>
      chargeRow(prisma, { currency, type, status, amountMinor, createdAt });
    await row(PaymentTransactionType.CHARGE, PaymentTransactionStatus.CAPTURED, 2_000_000_000);
    await row(PaymentTransactionType.CHARGE, PaymentTransactionStatus.CAPTURED, 2_000_000_000);
    await row(PaymentTransactionType.REFUND, PaymentTransactionStatus.REFUNDED, 300);
    await row(PaymentTransactionType.CHARGE, PaymentTransactionStatus.FAILED, 999);
    await row(PaymentTransactionType.REFUND, PaymentTransactionStatus.CAPTURED, 999);
    await row(PaymentTransactionType.CHARGE, PaymentTransactionStatus.CAPTURED, 1, new Date(0));

    const mine = (await repository.transactionMetrics(new Date('2000-01-01'))).filter(
      (metric) => metric.currency === currency,
    );

    expect(mine).toHaveLength(2);
    expect(mine).toEqual(
      expect.arrayContaining([
        { currency, type: 'CHARGE', status: 'CAPTURED', amountMinor: 4_000_000_000, count: 2 },
        { currency, type: 'REFUND', status: 'REFUNDED', amountMinor: 300, count: 1 },
      ]),
    );
  });

  it('groups subscriptions by plan and price version', async () => {
    const planId = uid('plan');
    const sub = (planPriceVersionId: string, status: SubscriptionStatus): Promise<unknown> =>
      subscriptionRow(prisma, { planId, planSlug: planId, planPriceVersionId, status });
    await sub('b', SubscriptionStatus.ACTIVE);
    await sub('a', SubscriptionStatus.ACTIVE);
    await sub('a', SubscriptionStatus.ACTIVE);
    await sub('a', SubscriptionStatus.PAUSED);

    expect(await repository.priceVersionSubscriberCounts(planId)).toEqual([
      { planPriceVersionId: 'a', count: 3 },
      { planPriceVersionId: 'b', count: 1 },
    ]);
    const metrics = (await repository.subscriptionMetrics()).filter((row) => row.planId === planId);
    expect(metrics.map((row) => row.status)).toEqual(['ACTIVE', 'ACTIVE', 'PAUSED']);
    expect(metrics.map((row) => row.count).sort()).toEqual([1, 1, 2]);
  });

  it('counts churn and failed payments from a date', async () => {
    await subscriptionRow(prisma, { status: SubscriptionStatus.CANCELLED, updatedAt: FUTURE });
    await subscriptionRow(prisma, { status: SubscriptionStatus.EXPIRED, updatedAt: FUTURE });
    await subscriptionRow(prisma, { updatedAt: FUTURE });
    await chargeRow(prisma, { status: PaymentTransactionStatus.FAILED, createdAt: FUTURE });
    await chargeRow(prisma, { createdAt: FUTURE });

    expect(await repository.countChurned(FUTURE)).toBe(2);
    expect(await repository.countFailedPayments(FUTURE)).toBe(1);
  });
});
