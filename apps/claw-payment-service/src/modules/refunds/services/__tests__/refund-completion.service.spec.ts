import { vi } from 'vitest';
import {
  BillingErrorCode,
  EntitlementGrantType,
  EventPattern,
  PaymentTransactionType,
  SubscriptionStatus,
} from '@claw/shared-types';

import { RefundStatus } from '../../../../generated/prisma';
import { RefundCompletionService } from '../refund-completion.service';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

describe('RefundCompletionService', () => {
  const now = new Date('2026-07-27T03:00:00.000Z');
  const refund = {
    id: 'refund-1',
    paymentTransactionId: 'charge-1',
    subscriptionId: 'subscription-1',
    invoiceId: 'invoice-1',
    userId: 'user-1',
    requestedByUserId: 'admin-1',
    gateway: 'PAYPAL',
    status: RefundStatus.PENDING,
    amountMinor: 4_000,
    currency: 'USD',
    idempotencyKey: 'request-key-1',
    providerIdempotencyKey: 'provider-key-1',
    providerRefundId: null,
    reason: 'Customer request',
    failureCode: null,
    completedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  const charge = {
    id: 'charge-1',
    amountMinor: 10_000,
    providerAmountMinor: 10_000,
    providerCurrency: 'USD',
  };
  const subscription = {
    id: 'subscription-1',
    userId: 'user-1',
    planId: 'plan-pro',
    planSlug: 'pro',
    planPriceVersionId: 'price-v1',
    status: SubscriptionStatus.ACTIVE,
    entitlementValidUntil: new Date('2026-08-27T00:00:00.000Z'),
  };
  const tx = {
    subscription: {
      update: vi.fn().mockResolvedValue({}),
      findUnique: vi.fn().mockResolvedValue(null),
    },
  };
  const prisma = {
    $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
  };
  const repository = {
    findForCompletion: vi.fn(),
    lockChargeOfRefund: vi.fn(),
    findById: vi.fn(),
    findByProviderRefundId: vi.fn(),
    findUnaccepted: vi.fn(),
    findCapturedCharge: vi.fn(),
    listReservedAmounts: vi.fn(),
    markProviderAccepted: vi.fn(),
    moveAnswer: vi.fn(),
    reserve: vi.fn(),
    markSucceeded: vi.fn(),
    sumSucceededAmount: vi.fn(),
  };
  const records = { recordReversal: vi.fn() };
  const outbox = { enqueue: vi.fn() };
  const creditTopups = { enqueueReversalInTransaction: vi.fn() };
  let service: RefundCompletionService;
  let db: PrismaService;
  // A write must get the transaction's own client, never the service's.
  const inTransaction = (): unknown => expect.toSatisfy((session: unknown) => session !== db);

  beforeEach(() => {
    vi.clearAllMocks();
    tx.subscription.update.mockResolvedValue({ id: 'subscription-1' });
    repository.findForCompletion.mockResolvedValue({ refund, charge, subscription });
    repository.markSucceeded.mockResolvedValue({
      ...refund,
      status: RefundStatus.SUCCEEDED,
      providerRefundId: 'provider-refund-1',
      completedAt: now,
    });
    repository.sumSucceededAmount.mockResolvedValue(4_000);
    records.recordReversal.mockResolvedValue('reversal-1');
    db = prismaDouble(prisma);
    service = new RefundCompletionService(
      db,
      repository as never,
      records as never,
      outbox as never,
      creditTopups as never,
    );
    vi.useFakeTimers().setSystemTime(now);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('records a partial refund without revoking the subscription', async () => {
    await service.complete('refund-1', 'provider-refund-1', 'correlation-1');

    expect(records.recordReversal).toHaveBeenCalledWith(
      inTransaction(),
      expect.objectContaining({
        type: PaymentTransactionType.REFUND,
        amountMinor: 4_000,
        reversesTransactionId: 'charge-1',
      }),
    );
    expect(tx.subscription.update).not.toHaveBeenCalled();
    expect(outbox.enqueue).toHaveBeenCalledWith(
      inTransaction(),
      expect.objectContaining({
        pattern: EventPattern.BILLING_PAYMENT_REFUNDED,
        payloadJson: expect.objectContaining({
          isFullRefund: false,
          refundedAmountMinor: 4_000,
          grantType: EntitlementGrantType.PAID_SUBSCRIPTION,
          entitlementValidUntil: '2026-08-27T00:00:00.000Z',
        }),
      }),
    );
  });

  it('revokes entitlement exactly when cumulative succeeded refunds equal the capture', async () => {
    repository.sumSucceededAmount.mockResolvedValueOnce(10_000);

    await service.complete('refund-1', 'provider-refund-1', 'correlation-2');

    expect(tx.subscription.update).toHaveBeenCalledWith({
      where: { id: 'subscription-1' },
      data: {
        status: SubscriptionStatus.REFUNDED,
        uniqueActiveKey: null,
        version: { increment: 1 },
      },
    });
    expect(outbox.enqueue).toHaveBeenCalledWith(
      inTransaction(),
      expect.objectContaining({
        payloadJson: expect.objectContaining({
          isFullRefund: true,
          entitlementValidUntil: now.toISOString(),
        }),
      }),
    );
  });

  it('is idempotent after a refund has already succeeded', async () => {
    repository.findForCompletion.mockResolvedValueOnce({
      refund: { ...refund, status: RefundStatus.SUCCEEDED },
      charge,
      subscription,
    });

    await service.complete('refund-1', 'provider-refund-1', 'correlation-3');

    expect(records.recordReversal).not.toHaveBeenCalled();
    expect(repository.markSucceeded).not.toHaveBeenCalled();
    expect(outbox.enqueue).not.toHaveBeenCalled();
  });

  it('fails with a stable not-found code before recording a reversal', async () => {
    repository.findForCompletion.mockResolvedValueOnce(null);

    await expect(
      service.complete('missing-refund', 'provider-refund-1', 'correlation-4'),
    ).rejects.toMatchObject({ code: BillingErrorCode.REFUND_NOT_FOUND });
    expect(records.recordReversal).not.toHaveBeenCalled();
    expect(repository.markSucceeded).not.toHaveBeenCalled();
  });

  it('routes a refunded CREDIT_TOPUP to the credit reversal, not the entitlement event', async () => {
    repository.findForCompletion.mockResolvedValue({
      refund: { ...refund, subscriptionId: null, amountMinor: 2_500 },
      charge: {
        id: 'charge-1',
        type: PaymentTransactionType.CREDIT_TOPUP,
        amountMinor: 2_500,
        providerAmountMinor: 2_500,
        providerCurrency: 'USD',
        priceSnapshotJson: {
          packageId: 'pkg-25',
          packageVersionId: 'cpv-9',
          creditMicroUsd: '15000000',
          amountMinor: 2_500,
          currency: 'USD',
        },
      },
      subscription: null,
    });

    await service.complete('refund-1', 'provider-refund-1', 'correlation-topup');

    expect(creditTopups.enqueueReversalInTransaction).toHaveBeenCalledWith(
      inTransaction(),
      expect.objectContaining({
        userId: 'user-1',
        sourcePaymentTransactionId: 'charge-1',
        packageId: 'pkg-25',
        packageVersionId: 'cpv-9',
        creditMicroUsd: 15_000_000n,
      }),
      'reversal-1',
    );
    // ADR-064 is untouched: a credit reversal revokes nothing, because the
    // money it returns never bought access.
    expect(tx.subscription.update).not.toHaveBeenCalled();
    expect(outbox.enqueue).not.toHaveBeenCalled();
  });

  it('reverses only the proportional credit for a partial top-up refund', async () => {
    repository.findForCompletion.mockResolvedValue({
      refund: { ...refund, subscriptionId: null, amountMinor: 500 },
      charge: {
        id: 'charge-1',
        type: PaymentTransactionType.CREDIT_TOPUP,
        amountMinor: 2_500,
        providerAmountMinor: 2_500,
        providerCurrency: 'USD',
        priceSnapshotJson: {
          packageId: 'pkg-25',
          packageVersionId: 'cpv-9',
          creditMicroUsd: '15000000',
          amountMinor: 2_500,
          currency: 'USD',
        },
      },
      subscription: null,
    });

    await service.complete('refund-1', 'provider-refund-1', 'correlation-topup');

    expect(creditTopups.enqueueReversalInTransaction).toHaveBeenCalledWith(
      inTransaction(),
      expect.objectContaining({ creditMicroUsd: 3_000_000n }),
      'reversal-1',
    );
  });

  it('refuses a top-up reversal whose frozen snapshot cannot be read', async () => {
    repository.findForCompletion.mockResolvedValue({
      refund: { ...refund, subscriptionId: null },
      charge: {
        id: 'charge-1',
        type: PaymentTransactionType.CREDIT_TOPUP,
        amountMinor: 2_500,
        providerAmountMinor: 2_500,
        providerCurrency: 'USD',
        priceSnapshotJson: null,
      },
      subscription: null,
    });

    // The money has already gone back. An operator ticket is a far better
    // outcome than a wallet quietly wrong by a guessed amount.
    await expect(
      service.complete('refund-1', 'provider-refund-1', 'correlation-topup'),
    ).rejects.toMatchObject({ code: BillingErrorCode.PAYMENT_REFERENCE_MISMATCH });
    expect(creditTopups.enqueueReversalInTransaction).not.toHaveBeenCalled();
  });

  it('converges when the compensating transaction was already recorded', async () => {
    records.recordReversal.mockResolvedValueOnce(null);

    await expect(
      service.complete('refund-1', 'provider-refund-1', 'correlation-5'),
    ).resolves.toEqual(expect.objectContaining({ status: RefundStatus.SUCCEEDED }));
    expect(repository.markSucceeded).toHaveBeenCalled();
    expect(repository.sumSucceededAmount).not.toHaveBeenCalled();
    expect(tx.subscription.update).not.toHaveBeenCalled();
    expect(outbox.enqueue).not.toHaveBeenCalled();
  });
  describe('recordAnswer', () => {
    const own = { ...refund, amountMinor: 4_000, providerRefundId: null };
    const holder = { ...own, id: 'refund-2', status: RefundStatus.SUCCEEDED };

    beforeEach(() => {
      repository.findById.mockResolvedValue(own);
      repository.findByProviderRefundId.mockResolvedValue(null);
      repository.findUnaccepted.mockResolvedValue(null);
      repository.findCapturedCharge.mockResolvedValue(charge);
      repository.listReservedAmounts.mockResolvedValue([]);
      repository.reserve.mockResolvedValue({ ...own, id: 'refund-3' });
    });

    it('saves the id on its own row under the charge lock', async () => {
      await service.recordAnswer('refund-1', 'gw-1');

      expect(repository.lockChargeOfRefund).toHaveBeenCalledWith(inTransaction(), 'refund-1');
      expect(repository.markProviderAccepted).toHaveBeenCalledWith(
        inTransaction(),
        'refund-1',
        'gw-1',
      );
    });

    it('takes the result back from the equal refund an event closed with our id', async () => {
      repository.findByProviderRefundId.mockResolvedValueOnce(holder);

      await service.recordAnswer('refund-1', 'gw-1');

      expect(repository.moveAnswer).toHaveBeenCalledWith(inTransaction(), holder, own);
      expect(repository.markProviderAccepted).not.toHaveBeenCalled();
    });

    it('leaves an id recorded on a row the gateway event created', async () => {
      const reported = { ...holder, requestedByUserId: 'provider:PAYPAL' };
      repository.findByProviderRefundId.mockResolvedValueOnce(reported);

      await expect(service.recordAnswer('refund-1', 'gw-1')).resolves.toBe(reported);
      expect(repository.moveAnswer).not.toHaveBeenCalled();
    });

    it.each([
      ['the equal refund still waiting', { ...own, id: 'refund-9' }, 'refund-9'],
      ['a new row', null, 'refund-3'],
    ])('gives a second refund to %s when another closed our row', async (_name, twin, id) => {
      repository.findById.mockResolvedValue({ ...holder, id: 'refund-1', providerRefundId: 'x' });
      repository.findUnaccepted.mockResolvedValueOnce(twin);

      await service.recordAnswer('refund-1', 'gw-1');

      expect(repository.markProviderAccepted).toHaveBeenCalledWith(inTransaction(), id, 'gw-1');
    });

    it('records nothing when no balance is left for a second refund', async () => {
      const closed = { ...holder, id: 'refund-1', providerRefundId: 'x' };
      repository.findById.mockResolvedValue(closed);
      repository.listReservedAmounts.mockResolvedValueOnce([charge.amountMinor]);

      await expect(service.recordAnswer('refund-1', 'gw-1')).resolves.toBe(closed);
      expect(repository.reserve).not.toHaveBeenCalled();
    });
  });
});
