import { Logger } from '@nestjs/common';

import { erasedUserId } from '../../utilities/erased-user.utility';
import { AccountDeletionService } from '../account-deletion.service';

const EVENT = {
  eventId: 'event-1',
  userId: 'user-secret-id',
  deletedAt: '2026-12-12T10:00:00.000Z',
};
const done = { removed: 0, exhausted: false };
const removed = {
  checkoutSessions: { removed: 2, exhausted: false },
  prorationQuotes: done,
  idempotencyRecords: done,
  paymentMethods: { removed: 1, exhausted: false },
  outboxEvents: done,
};
const ledger = {
  invoices: 3,
  invoiceDeliveriesDeleted: 3,
  transactions: 3,
  refunds: 0,
  refundsRequestedByUser: 0,
  subscriptions: 1,
  subscriptionsEnded: 1,
  billingCustomers: 1,
};

function build() {
  const order: string[] = [];
  const repository = {
    findGatewayBoundSubscriptions: vi.fn(async () => {
      order.push('find');
      return [{ id: 'sub-1' }];
    }),
    deleteNonLedgerData: vi.fn(async () => {
      order.push('delete');
      return removed;
    }),
    anonymiseLedger: vi.fn(async (_userId: string, _placeholder: string) => {
      order.push('anonymise');
      return ledger;
    }),
  };
  const gatewayCancel = {
    cancelAll: vi.fn(async () => {
      order.push('cancel');
      return { cancelled: 1, failed: 0, skipped: 0 };
    }),
  };
  const service = new AccountDeletionService(repository as never, gatewayCancel as never);
  return { order, repository, gatewayCancel, service };
}

describe('Payment AccountDeletionService', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('cancels at the gateway BEFORE anonymising, because the provider id is bound to the user id', async () => {
    const { order, service } = build();

    await service.handle(EVENT);

    expect(order).toEqual(['find', 'cancel', 'delete', 'anonymise']);
  });

  it('works on the event user only and writes the one-way placeholder', async () => {
    const { repository, gatewayCancel, service } = build();

    await service.handle(EVENT);

    expect(repository.findGatewayBoundSubscriptions).toHaveBeenCalledWith('user-secret-id');
    expect(gatewayCancel.cancelAll).toHaveBeenCalledWith([{ id: 'sub-1' }]);
    expect(repository.deleteNonLedgerData).toHaveBeenCalledWith('user-secret-id');
    expect(repository.anonymiseLedger).toHaveBeenCalledWith(
      'user-secret-id',
      erasedUserId('event-1', 'user-secret-id'),
    );
  });

  it('uses the same placeholder in every round of the same event', async () => {
    const { repository, service } = build();

    await service.handle(EVENT);
    await service.handle({ ...EVENT, round: 2 });

    const placeholders = repository.anonymiseLedger.mock.calls.map((call) => call[1]);
    expect(placeholders[0]).toBe(placeholders[1]);
  });

  it('logs the event id and counts, never the account id', async () => {
    const lines: string[] = [];
    vi.spyOn(Logger.prototype, 'log').mockImplementation((message: unknown) => {
      lines.push(String(message));
    });
    const { service } = build();

    await service.handle({ ...EVENT, round: 1 });

    const text = lines.join('\n');
    expect(text).toContain('event=event-1');
    expect(text).toContain('round=1');
    expect(text).toContain('invoices=3');
    expect(text).not.toContain('user-secret-id');
  });

  it.each([[undefined], [0], [1]])(
    'keeps the ledger untouched and fails the event when the gateway cancel failed (round %s)',
    async (round) => {
      const { repository, gatewayCancel, service } = build();
      gatewayCancel.cancelAll.mockResolvedValue({ cancelled: 0, failed: 1, skipped: 0 });

      await expect(service.handle({ ...EVENT, round })).rejects.toThrow(
        'gateway cancellation failed',
      );

      expect(repository.deleteNonLedgerData).toHaveBeenCalledTimes(1);
      expect(repository.anonymiseLedger).not.toHaveBeenCalled();
    },
  );

  it('goes on in the final round after a failed cancel, and says so as an error', async () => {
    const errors: string[] = [];
    vi.spyOn(Logger.prototype, 'error').mockImplementation((message: unknown) => {
      errors.push(String(message));
    });
    const { repository, gatewayCancel, service } = build();
    gatewayCancel.cancelAll.mockResolvedValue({ cancelled: 0, failed: 1, skipped: 0 });

    await expect(service.handle({ ...EVENT, round: 2 })).resolves.toBeUndefined();

    expect(repository.anonymiseLedger).toHaveBeenCalledTimes(1);
    expect(errors.join('\n')).toContain('gatewayFailed=1');
    expect(errors.join('\n')).not.toContain('user-secret-id');
  });

  it('retries a failed cancel: the next round finds the subscription still live and succeeds', async () => {
    const { repository, gatewayCancel, service } = build();
    gatewayCancel.cancelAll.mockResolvedValueOnce({ cancelled: 0, failed: 1, skipped: 0 });

    await expect(service.handle(EVENT)).rejects.toThrow('gateway cancellation failed');
    await expect(service.handle({ ...EVENT, round: 1 })).resolves.toBeUndefined();

    expect(repository.findGatewayBoundSubscriptions).toHaveBeenCalledTimes(2);
    expect(repository.anonymiseLedger).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a missing user id', { eventId: 'e', deletedAt: EVENT.deletedAt }],
    ['an empty user id', { ...EVENT, userId: '' }],
    ['a bad timestamp', { ...EVENT, deletedAt: 'yesterday' }],
    ['a non-object payload', 'user.deleted'],
  ])('rejects %s without touching data', async (_label, payload) => {
    const { repository, gatewayCancel, service } = build();

    await expect(service.handle(payload)).rejects.toThrow('Invalid user deletion event');

    expect(repository.findGatewayBoundSubscriptions).not.toHaveBeenCalled();
    expect(gatewayCancel.cancelAll).not.toHaveBeenCalled();
    expect(repository.deleteNonLedgerData).not.toHaveBeenCalled();
    expect(repository.anonymiseLedger).not.toHaveBeenCalled();
  });

  it('propagates a repository failure so the broker retries, and a retry completes', async () => {
    const { repository, service } = build();
    repository.anonymiseLedger.mockRejectedValueOnce(new Error('db down'));

    await expect(service.handle(EVENT)).rejects.toThrow('db down');
    await expect(service.handle(EVENT)).resolves.toBeUndefined();
  });

  it('propagates a failure of the non-ledger deletion before the ledger is touched', async () => {
    const { repository, service } = build();
    repository.deleteNonLedgerData.mockRejectedValueOnce(new Error('db down'));

    await expect(service.handle(EVENT)).rejects.toThrow('db down');

    expect(repository.anonymiseLedger).not.toHaveBeenCalled();
  });

  it('fails the event when a batch cap was reached, so the retry resumes', async () => {
    const { repository, service } = build();
    repository.deleteNonLedgerData.mockResolvedValueOnce({
      ...removed,
      checkoutSessions: { removed: 200000, exhausted: true },
    });

    await expect(service.handle(EVENT)).rejects.toThrow('batch cap reached');
  });

  it('is safe to run again: a second run that finds nothing succeeds', async () => {
    const { repository, service } = build();
    repository.findGatewayBoundSubscriptions.mockResolvedValue([]);
    repository.anonymiseLedger.mockResolvedValue({
      invoices: 0,
      invoiceDeliveriesDeleted: 0,
      transactions: 0,
      refunds: 0,
      refundsRequestedByUser: 0,
      subscriptions: 0,
      subscriptionsEnded: 0,
      billingCustomers: 0,
    });

    await service.handle(EVENT);
    await expect(service.handle({ ...EVENT, round: 1 })).resolves.toBeUndefined();
  });
});
