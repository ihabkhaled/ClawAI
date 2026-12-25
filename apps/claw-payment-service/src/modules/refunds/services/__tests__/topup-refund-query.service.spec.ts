import { beforeEach, describe, expect, it, vi } from 'vitest';

import { type AdminTopupTransaction } from '../../types/topup-refund.types';
import { TopupRefundQueryService } from '../topup-refund-query.service';

const snapshot = {
  packageId: 'pack-30',
  packageVersionId: 'pack-30-v1',
  creditMicroUsd: '30000000',
  amountMinor: 3000,
  currency: 'USD',
};

function charge(id: string, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    userId: 'user-1',
    gateway: 'PAYPAL',
    amountMinor: 3000,
    currency: 'USD',
    capturedAt: new Date('2026-12-25T00:00:00Z'),
    priceSnapshotJson: snapshot,
    refunds: [],
    ...over,
  };
}

describe('TopupRefundQueryService', () => {
  const topups = { listBoughtCreditCharges: vi.fn() };
  const refunds = {
    listOpenTopupRefunds: vi.fn(),
    listUnsettledReversalCredits: vi.fn(),
    staleCallBefore: vi.fn(() => new Date(0)),
  };
  const wallet = { read: vi.fn() };
  const settings = { get: vi.fn(() => 60_000) };
  const service = new TopupRefundQueryService(
    {} as never,
    topups as never,
    refunds as never,
    wallet as never,
    settings as never,
  );

  const page = (charges: unknown[], total = charges.length): void => {
    topups.listBoughtCreditCharges.mockResolvedValue({ charges, total });
  };
  const list = async (): Promise<AdminTopupTransaction[]> =>
    (await service.listTopupTransactions({ page: 1, limit: 20 })).data;

  beforeEach(() => {
    vi.clearAllMocks();
    page([charge('charge-1')]);
    refunds.listOpenTopupRefunds.mockResolvedValue([]);
    refunds.listUnsettledReversalCredits.mockResolvedValue([]);
    wallet.read.mockResolvedValue({ purchasedMicroUsd: 10_000_000, availableMicroUsd: 12_000_000 });
  });

  it('shows what was paid, what is unspent and what can be refunded', async () => {
    const [row] = await list();

    expect(row).toMatchObject({
      paidAmountMinor: 3000,
      remainingAmountMinor: 3000,
      unspentAmountMinor: 1000,
      refundableAmountMinor: 1000,
    });
  });

  it('never offers more than the money still on the payment', async () => {
    wallet.read.mockResolvedValue({ purchasedMicroUsd: 90_000_000, availableMicroUsd: 90_000_000 });
    page([
      charge('charge-1', {
        refunds: [
          { amountMinor: 2500, status: 'SUCCEEDED', automatic: false },
          { amountMinor: 500, status: 'FAILED', automatic: false },
        ],
      }),
    ]);

    const [row] = await list();

    expect(row).toMatchObject({
      remainingAmountMinor: 500,
      unspentAmountMinor: 3000,
      refundableAmountMinor: 500,
    });
  });

  it('subtracts credit that an open or unsettled refund has already claimed', async () => {
    refunds.listOpenTopupRefunds.mockResolvedValue([
      { amountMinor: 400, chargedMinor: 3000, priceSnapshot: snapshot },
    ]);
    refunds.listUnsettledReversalCredits.mockResolvedValue(['1000000']);

    const [row] = await list();

    expect(row?.refundableAmountMinor).toBe(500);
  });

  it('shows the amounts as unknown when the balance cannot be read', async () => {
    wallet.read.mockRejectedValue(new Error('down'));

    const [row] = await list();

    expect(row).toMatchObject({
      paidAmountMinor: 3000,
      unspentAmountMinor: null,
      refundableAmountMinor: null,
    });
  });

  it('shows the amounts as unknown when the purchase does not say how much credit it gave', async () => {
    page([charge('charge-1', { priceSnapshotJson: null })]);

    const [row] = await list();

    expect(row?.refundableAmountMinor).toBeNull();
  });

  it('reads each balance once, however many top-ups a user has', async () => {
    page([charge('charge-1'), charge('charge-2'), charge('charge-3', { userId: 'user-2' })]);

    await expect(list()).resolves.toHaveLength(3);
    expect(wallet.read).toHaveBeenCalledTimes(2);
  });

  it('says what has left the payment and what is still on its way, ignoring failed tries', async () => {
    page([
      charge('charge-1', {
        refunds: [
          { amountMinor: 700, status: 'SUCCEEDED', automatic: false },
          { amountMinor: 200, status: 'SUCCEEDED', automatic: false },
          { amountMinor: 300, status: 'PENDING', automatic: false },
          { amountMinor: 900, status: 'FAILED', automatic: false },
        ],
      }),
    ]);

    const [row] = await list();

    expect(row).toMatchObject({
      refundedAmountMinor: 900,
      pendingAmountMinor: 300,
      remainingAmountMinor: 1800,
    });
  });

  it('says when the gateway answer to a refund is unknown', async () => {
    page([
      charge('charge-1', {
        refunds: [
          {
            amountMinor: 300,
            status: 'PENDING',
            automatic: false,
            providerRefundId: null,
            failureCode: 'REFUND_ANSWER_UNKNOWN',
          },
        ],
      }),
    ]);

    const [row] = await list();

    expect(row?.automaticRefund).toBe('UNKNOWN');
  });

  it('asks for the wanted page and reports how many pages there are', async () => {
    page([charge('charge-41')], 41);

    const result = await service.listTopupTransactions({ page: 3, limit: 20 });

    expect(topups.listBoughtCreditCharges).toHaveBeenCalledWith(40, 20);
    expect(result.meta).toEqual({ total: 41, page: 3, limit: 20, totalPages: 3 });
  });
});
