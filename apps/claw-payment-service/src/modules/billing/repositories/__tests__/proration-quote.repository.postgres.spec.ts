import { ProrationQuoteStatus } from '@claw/shared-types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  subscriptionRow,
  uid,
} from '../../../../infrastructure/database/prisma/__tests__/support/money-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { ProrationQuoteRepository } from '../proration-quote.repository';

describe.skipIf(!specDatabaseUrl)('ProrationQuoteRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let repository: ProrationQuoteRepository;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new ProrationQuoteRepository(prisma);
  });

  afterAll(async () => close());

  it('is consumed once, and only while active', async () => {
    const subscription = await subscriptionRow(prisma);
    const quote = await repository.create({
      userId: subscription.userId,
      subscriptionId: subscription.id,
      currentPlanId: 'plan-pro',
      currentPlanSlug: 'pro',
      currentPlanPriceVersionId: 'ppv-1',
      currentAmountMinor: 1999,
      targetPlanId: 'plan-max',
      targetPlanSlug: 'max',
      targetPlanPriceVersionId: 'ppv-max',
      targetAmountMinor: 4999,
      targetBillingInterval: 'MONTHLY',
      currency: 'USD',
      effectiveAt: new Date('2026-01-15T00:00:00.000Z'),
      remainingRatioScaled: 500_000,
      unusedCurrentCreditMinor: 999,
      targetRemainingChargeMinor: 2499,
      amountDueMinor: 1500,
      status: ProrationQuoteStatus.ACTIVE,
      expiresAt: new Date('2026-01-16T00:00:00.000Z'),
    });

    const results = await Promise.all([
      repository.consumeIfActive(quote.id, ProrationQuoteStatus.ACTIVE),
      repository.consumeIfActive(quote.id, ProrationQuoteStatus.ACTIVE),
    ]);

    expect([...results].sort()).toEqual([0, 1]);
    const consumed = await repository.findById(quote.id);
    expect(consumed).toMatchObject({ status: 'CONSUMED', amountDueMinor: 1500 });
    expect(consumed?.consumedAt).toBeInstanceOf(Date);

    await repository.markStatus(quote.id, ProrationQuoteStatus.EXPIRED);
    expect((await repository.findById(quote.id))?.status).toBe(ProrationQuoteStatus.EXPIRED);
    await expect(repository.markStatus(uid('q'), ProrationQuoteStatus.EXPIRED)).rejects.toThrow(
      'ProrationQuote',
    );
  });
});
