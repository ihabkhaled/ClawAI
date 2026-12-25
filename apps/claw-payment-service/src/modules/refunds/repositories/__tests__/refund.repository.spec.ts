import { vi } from 'vitest';
import {
  BillingGateway,
  PaymentTransactionStatus,
  PaymentTransactionType,
} from '@claw/shared-types';

import { RefundStatus } from '../../../../generated/prisma';
import { REFUNDABLE_CHARGE_TYPES } from '../../constants/refundable-charge.constants';
import {
  createLoadedSettingsReader,
  createSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { RefundRepository } from '../refund.repository';

describe('RefundRepository', () => {
  const prisma = {
    paymentTransaction: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
    },
    refund: {
      aggregate: vi.fn(),
      create: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      findUniqueOrThrow: vi.fn(),
    },
    $queryRaw: vi.fn(),
    $transaction: vi.fn(async (work: (client: unknown) => Promise<unknown>): Promise<unknown> =>
      work(prisma),
    ),
  };
  const repository = new RefundRepository(prisma as never, createSettingsReader());
  const capturedCharge = {
    id: 'charge-1',
    userId: 'user-1',
    subscriptionId: 'subscription-1',
    type: PaymentTransactionType.CHARGE,
    gateway: BillingGateway.PAYPAL,
    amountMinor: 10_000,
    currency: 'USD',
    providerAmountMinor: 10_000,
    providerCurrency: 'USD',
    providerTransactionId: 'capture-1',
  };
  const refund = {
    id: 'refund-1',
    paymentTransactionId: 'charge-1',
    subscriptionId: 'subscription-1',
    invoiceId: null,
    userId: 'user-1',
    requestedByUserId: 'admin-1',
    gateway: BillingGateway.PAYPAL,
    status: RefundStatus.PENDING,
    amountMinor: 2_500,
    currency: 'USD',
    providerAmountMinor: 2_500,
    providerCurrency: 'USD',
    idempotencyKey: 'request-1',
    providerIdempotencyKey: 'provider-request-1',
    providerRefundId: null,
    reason: 'Customer request',
    failureCode: null,
    automatic: false,
    attempts: 0,
    nextAttemptAt: null,
    completedAt: null,
    createdAt: new Date('2026-07-27T10:00:00.000Z'),
    updatedAt: new Date('2026-07-27T10:00:00.000Z'),
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('finds an operator refund by its scoped idempotency key', async () => {
    prisma.refund.findUnique.mockResolvedValueOnce(refund);

    await expect(repository.findByIdempotencyKey('admin-1', 'request-1')).resolves.toBe(refund);
    expect(prisma.refund.findUnique).toHaveBeenCalledWith({
      where: {
        requestedByUserId_idempotencyKey: {
          requestedByUserId: 'admin-1',
          idempotencyKey: 'request-1',
        },
      },
    });
  });

  it('finds a provider refund by gateway and provider identifier', async () => {
    prisma.refund.findUnique.mockResolvedValueOnce(refund);

    await expect(
      repository.findByProviderRefundId(BillingGateway.PAYPAL, 'provider-refund-1'),
    ).resolves.toBe(refund);
    expect(prisma.refund.findUnique).toHaveBeenCalledWith({
      where: {
        gateway_providerRefundId: {
          gateway: BillingGateway.PAYPAL,
          providerRefundId: 'provider-refund-1',
        },
      },
    });
  });

  it('returns an eligible captured charge with its provider reference', async () => {
    prisma.paymentTransaction.findFirst.mockResolvedValueOnce(capturedCharge);

    await expect(repository.findCapturedCharge('charge-1')).resolves.toEqual(capturedCharge);
    expect(prisma.paymentTransaction.findFirst).toHaveBeenCalledWith({
      where: {
        id: 'charge-1',
        type: { in: REFUNDABLE_CHARGE_TYPES },
        status: PaymentTransactionStatus.CAPTURED,
        // Deliberately NOT `subscriptionId: { not: null }`: a PAYG credit
        // top-up is a real captured charge that buys a balance, not a plan.
        providerTransactionId: { not: null },
      },
    });
  });

  it('finds a captured CREDIT_TOPUP even though it has no subscription', async () => {
    prisma.paymentTransaction.findFirst.mockResolvedValueOnce({
      ...capturedCharge,
      subscriptionId: null,
      type: PaymentTransactionType.CREDIT_TOPUP,
    });

    // Refusing to find it here would leave a refunded top-up with the money
    // returned and the credit still spendable.
    await expect(repository.findCapturedCharge('charge-1')).resolves.toEqual(
      expect.objectContaining({
        subscriptionId: null,
        type: PaymentTransactionType.CREDIT_TOPUP,
      }),
    );
  });

  it('does not expose a charge that is absent or lacks a required relation', async () => {
    prisma.paymentTransaction.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ ...capturedCharge, providerTransactionId: null })
      .mockResolvedValueOnce({ ...capturedCharge, type: 'SOMETHING_NEWER' });

    await expect(repository.findCapturedCharge('missing')).resolves.toBeNull();
    await expect(repository.findCapturedCharge('unsettled')).resolves.toBeNull();
    // A type this build cannot classify is refused rather than guessed at: the
    // column is TEXT, and guessing decides whether a plan or a wallet is hit.
    await expect(repository.findCapturedCharge('unknown-type')).resolves.toBeNull();
  });

  it('lists recent captured charges with only reserved refund amounts', async () => {
    const capturedAt = new Date('2026-07-27T10:00:00.000Z');
    prisma.paymentTransaction.findMany.mockResolvedValueOnce([
      {
        id: 'charge-1',
        userId: 'user-1',
        subscriptionId: 'subscription-1',
        gateway: BillingGateway.PAYPAL,
        amountMinor: 10_000,
        currency: 'USD',
        providerAmountMinor: 10_000,
        providerCurrency: 'USD',
        capturedAt,
        refunds: [{ amountMinor: 2_500, status: RefundStatus.PENDING, automatic: false }],
      },
    ]);
    prisma.paymentTransaction.findMany.mockResolvedValueOnce([]);

    await expect(repository.listRefundableCharges()).resolves.toEqual([
      {
        id: 'charge-1',
        userId: 'user-1',
        subscriptionId: 'subscription-1',
        gateway: BillingGateway.PAYPAL,
        amountMinor: 10_000,
        currency: 'USD',
        providerAmountMinor: 10_000,
        providerCurrency: 'USD',
        capturedAt,
        reservedAmounts: [2_500],
        automaticRefund: null,
        unansweredAmountMinor: null,
        unansweredRefundId: null,
      },
    ]);
    expect(prisma.paymentTransaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        take: 50,
        orderBy: { capturedAt: 'desc' },
        where: expect.objectContaining({ capturedAt: { not: null } }),
      }),
    );
  });

  it('drops defensive rows that lack a subscription or capture timestamp', async () => {
    prisma.paymentTransaction.findMany.mockResolvedValueOnce([
      {
        ...capturedCharge,
        subscriptionId: null,
        capturedAt: new Date('2026-07-27T10:00:00.000Z'),
        refunds: [],
      },
      {
        ...capturedCharge,
        capturedAt: null,
        refunds: [],
      },
    ]);
    prisma.paymentTransaction.findMany.mockResolvedValueOnce([]);

    await expect(repository.listRefundableCharges()).resolves.toEqual([]);
  });

  it('lists only amounts that reserve captured balance', async () => {
    prisma.refund.findMany.mockResolvedValueOnce([{ amountMinor: 2_500 }, { amountMinor: 1_000 }]);

    await expect(repository.listReservedAmounts('charge-1')).resolves.toEqual([2_500, 1_000]);
    expect(prisma.refund.findMany).toHaveBeenCalledWith({
      where: {
        paymentTransactionId: 'charge-1',
        status: { in: [RefundStatus.PENDING, RefundStatus.SUCCEEDED] },
      },
      select: { amountMinor: true },
    });
  });

  it('persists an immutable refund reservation from the captured charge', async () => {
    prisma.refund.create.mockResolvedValueOnce(refund);

    await expect(
      repository.reserve({
        requestedByUserId: 'admin-1',
        paymentTransactionId: 'charge-1',
        amountMinor: 2_500,
        idempotencyKey: 'request-1',
        providerIdempotencyKey: 'provider-request-1',
        reason: 'Customer request',
        charge: capturedCharge,
        providerAmountMinor: 2_500,
        providerCurrency: 'USD',
      }),
    ).resolves.toBe(refund);
    expect(prisma.refund.create).toHaveBeenCalledWith({
      data: {
        paymentTransactionId: 'charge-1',
        subscriptionId: 'subscription-1',
        invoiceId: null,
        userId: 'user-1',
        requestedByUserId: 'admin-1',
        gateway: BillingGateway.PAYPAL,
        status: RefundStatus.PENDING,
        amountMinor: 2_500,
        currency: 'USD',
        providerAmountMinor: 2_500,
        providerCurrency: 'USD',
        idempotencyKey: 'request-1',
        providerIdempotencyKey: 'provider-request-1',
        reason: 'Customer request',
      },
    });
  });

  it('records provider acceptance and stable provider failure state', async () => {
    prisma.refund.findUniqueOrThrow.mockResolvedValueOnce({
      ...refund,
      providerRefundId: 'provider-refund-1',
    });
    await expect(
      repository.markProviderAccepted(prisma as never, 'refund-1', 'provider-refund-1'),
    ).resolves.toEqual(expect.objectContaining({ providerRefundId: 'provider-refund-1' }));
    expect(prisma.refund.updateMany).toHaveBeenNthCalledWith(1, {
      where: { id: 'refund-1', status: { not: RefundStatus.SUCCEEDED } },
      data: {
        status: RefundStatus.PENDING,
        providerRefundId: 'provider-refund-1',
        failureCode: null,
        nextAttemptAt: null,
        attempts: { increment: 1 },
      },
    });

    await expect(repository.markFailed('refund-1', 'PROVIDER_REJECTED')).resolves.toBe(true);
    expect(prisma.refund.updateMany).toHaveBeenNthCalledWith(2, {
      where: { id: 'refund-1', status: RefundStatus.PENDING, providerRefundId: null },
      data: { status: RefundStatus.FAILED, failureCode: 'PROVIDER_REJECTED' },
    });
  });

  it('writes nothing on a late failure of a refund that is already settled', async () => {
    prisma.refund.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(repository.markFailed('refund-1', 'PROVIDER_REJECTED')).resolves.toBe(false);

    prisma.refund.findUnique.mockResolvedValueOnce({ ...refund, attempts: 11 });
    prisma.refund.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(repository.markAutomaticAttemptFailed('refund-1', 'GATEWAY_DOWN')).resolves.toBe(
      'SETTLED',
    );
  });

  it('hydrates the locked completion context and preserves a missing result', async () => {
    const transaction = {
      refund: {
        findUnique: vi
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({
            ...refund,
            paymentTransaction: capturedCharge,
            subscription: { id: 'subscription-1', planId: 'plan-pro' },
          }),
      },
    };

    await expect(repository.findForCompletion(transaction as never, 'missing')).resolves.toBeNull();
    await expect(repository.findForCompletion(transaction as never, 'refund-1')).resolves.toEqual({
      refund,
      charge: capturedCharge,
      subscription: { id: 'subscription-1', planId: 'plan-pro' },
    });
    expect(transaction.refund.findUnique).toHaveBeenLastCalledWith({
      where: { id: 'refund-1' },
      include: { paymentTransaction: true, subscription: true },
    });
  });

  it('marks completion and sums only succeeded refund amounts', async () => {
    const completedAt = new Date('2026-07-27T11:00:00.000Z');
    const transaction = {
      refund: {
        aggregate: vi
          .fn()
          .mockResolvedValueOnce({ _sum: { amountMinor: 4_000 } })
          .mockResolvedValueOnce({ _sum: { amountMinor: null } }),
        update: vi.fn().mockResolvedValueOnce({
          ...refund,
          status: RefundStatus.SUCCEEDED,
          providerRefundId: 'provider-refund-1',
          completedAt,
        }),
      },
    };

    await expect(
      repository.markSucceeded(transaction as never, 'refund-1', 'provider-refund-1', completedAt),
    ).resolves.toEqual(expect.objectContaining({ status: RefundStatus.SUCCEEDED }));
    expect(transaction.refund.update).toHaveBeenCalledWith({
      where: { id: 'refund-1' },
      data: {
        status: RefundStatus.SUCCEEDED,
        providerRefundId: 'provider-refund-1',
        failureCode: null,
        completedAt,
      },
    });

    await expect(repository.sumSucceededAmount(transaction as never, 'charge-1')).resolves.toBe(
      4_000,
    );
    await expect(repository.sumSucceededAmount(transaction as never, 'charge-2')).resolves.toBe(0);
    expect(transaction.refund.aggregate).toHaveBeenCalledWith({
      where: {
        paymentTransactionId: 'charge-1',
        status: RefundStatus.SUCCEEDED,
      },
      _sum: { amountMinor: true },
    });
  });

  describe('markAutomaticAttemptFailed retry delay', () => {
    const now = new Date('2026-12-12T10:00:00.000Z');

    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(now);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    async function nextAttemptAfter(repo: RefundRepository, attempts: number): Promise<number> {
      prisma.refund.findUnique.mockResolvedValueOnce({ ...refund, attempts });
      await repo.markAutomaticAttemptFailed('refund-1', 'GATEWAY_DOWN');
      const data = prisma.refund.updateMany.mock.calls[0]?.[0].data as { nextAttemptAt: Date };
      return data.nextAttemptAt.getTime() - now.getTime();
    }

    it('waits 60 s after the first failure by default, the old constant, and doubles each time', async () => {
      await expect(nextAttemptAfter(repository, 0)).resolves.toBe(60_000);
      vi.clearAllMocks();
      await expect(nextAttemptAfter(repository, 1)).resolves.toBe(120_000);
      vi.clearAllMocks();
      await expect(nextAttemptAfter(repository, 6)).resolves.toBe(60_000 * 64);
      vi.clearAllMocks();
      await expect(nextAttemptAfter(repository, 9)).resolves.toBe(60_000 * 64);
    });

    it('marks the last allowed attempt FAILED so a person takes over', async () => {
      prisma.refund.findUnique.mockResolvedValueOnce({ ...refund, attempts: 11 });

      await expect(repository.markAutomaticAttemptFailed('refund-1', 'GATEWAY_DOWN')).resolves.toBe(
        'EXHAUSTED',
      );

      expect(prisma.refund.updateMany).toHaveBeenCalledWith({
        where: { id: 'refund-1', status: RefundStatus.PENDING, providerRefundId: null },
        data: {
          status: RefundStatus.FAILED,
          failureCode: 'AUTOMATIC_REFUND_EXHAUSTED',
          attempts: { increment: 1 },
          nextAttemptAt: null,
        },
      });
    });

    it('records the failure and counts the attempt', async () => {
      prisma.refund.findUnique.mockResolvedValueOnce({ ...refund, attempts: 0 });

      await repository.markAutomaticAttemptFailed('refund-1', 'GATEWAY_DOWN');

      expect(prisma.refund.updateMany).toHaveBeenCalledWith({
        where: { id: 'refund-1', status: RefundStatus.PENDING, providerRefundId: null },
        data: {
          status: RefundStatus.PENDING,
          failureCode: 'GATEWAY_DOWN',
          attempts: { increment: 1 },
          nextAttemptAt: new Date(now.getTime() + 60_000),
        },
      });
    });

    it('treats a missing row as the first attempt', async () => {
      prisma.refund.findUnique.mockResolvedValueOnce(null);

      await repository.markAutomaticAttemptFailed('refund-1', 'GATEWAY_DOWN');

      const data = prisma.refund.updateMany.mock.calls[0]?.[0].data as { nextAttemptAt: Date };
      expect(data.nextAttemptAt.getTime() - now.getTime()).toBe(60_000);
    });

    it('uses the base an admin stored', async () => {
      const settings = await createLoadedSettingsReader(async () => [
        storedRow('payment.automaticRefundRetryBaseMs', '300000'),
      ]);

      await expect(
        nextAttemptAfter(new RefundRepository(prisma as never, settings), 2),
      ).resolves.toBe(300_000 * 4);
    });

    it('keeps 60 s when the stored base is out of range, never a clamped value', async () => {
      const settings = await createLoadedSettingsReader(async () => [
        storedRow('payment.automaticRefundRetryBaseMs', '5000'),
      ]);

      await expect(
        nextAttemptAfter(new RefundRepository(prisma as never, settings), 0),
      ).resolves.toBe(60_000);
    });

    it('keeps 60 s when the registry could never be read', async () => {
      const settings = createSettingsReader(async () => {
        throw new Error('registry down');
      });
      await settings.refresh().catch(() => undefined);

      await expect(
        nextAttemptAfter(new RefundRepository(prisma as never, settings), 0),
      ).resolves.toBe(60_000);
    });
  });

  it.each([
    ['bought a plan', { subscriptionId: 'subscription-1', type: PaymentTransactionType.CHARGE }],
    ['bought credit', { subscriptionId: null, type: PaymentTransactionType.CREDIT_TOPUP }],
  ])('never refunds by itself a payment that %s', async (_name, existing) => {
    const create = vi.fn();
    prisma.$transaction.mockImplementationOnce(async (work) =>
      work({
        paymentTransaction: { findUnique: vi.fn().mockResolvedValue(existing), create },
        refund: { create },
      }),
    );

    await expect(
      repository.prepareAutomaticCompensation({
        checkoutSessionId: 'session-1',
        userId: 'user-1',
        gateway: BillingGateway.PAYMOB,
        providerTransactionId: 'capture-1',
        providerOrderId: null,
        amountMinor: 1999,
        currency: 'USD',
        failureCode: 'PAYMENT_NOT_VERIFIED',
        reason: 'POST_CAPTURE_ACTIVATION_FAILURE',
      }),
    ).resolves.toBeNull();
    expect(create).not.toHaveBeenCalled();
  });
});
