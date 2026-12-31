import { SubscriptionStatus } from '@claw/shared-types';

import { LIVE_SUBSCRIPTION_STATUSES } from '../../constants/account-deletion.constants';
import { AccountDeletionRepository } from '../account-deletion.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

function purgeable(ids: string[][]) {
  const findMany = vi.fn();
  for (const batch of ids) {
    findMany.mockResolvedValueOnce(batch.map((id) => ({ id })));
  }
  findMany.mockResolvedValue([]);
  return {
    findMany,
    deleteMany: vi.fn(async (args: { where: { userId?: string; id: { in: string[] } } }) => ({
      count: args.where.id.in.length,
    })),
  };
}

function updater(count = 1) {
  return { updateMany: vi.fn().mockResolvedValue({ count }) };
}

function buildTx(count = 1) {
  return {
    $queryRaw: vi.fn().mockResolvedValue([]),
    invoiceDelivery: { deleteMany: vi.fn().mockResolvedValue({ count }) },
    invoice: updater(count),
    paymentTransaction: updater(count),
    refund: updater(count),
    subscription: updater(count),
    billingCustomer: updater(count),
    tunableSettingHistory: updater(count),
    tunableSetting: updater(count),
  };
}

function build(options?: { tx?: ReturnType<typeof buildTx>; purge?: Record<string, string[][]> }) {
  const tx = options?.tx ?? buildTx();
  const purge = options?.purge ?? {};
  const prisma = {
    checkoutSession: purgeable(purge['checkout'] ?? [['c1']]),
    prorationQuote: purgeable(purge['quote'] ?? [['q1']]),
    idempotencyRecord: purgeable(purge['idem'] ?? [['i1']]),
    paymentMethod: purgeable(purge['method'] ?? [['m1']]),
    outboxEvent: purgeable(purge['outbox'] ?? [['o1']]),
    subscription: { findMany: vi.fn().mockResolvedValue([{ id: 'sub-1' }]) },
    $transaction: vi.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)),
  };
  return { prisma, tx, repository: new AccountDeletionRepository(prismaDouble(prisma)) };
}

describe('Payment AccountDeletionRepository', () => {
  describe('findGatewayBoundSubscriptions', () => {
    it('reads only the user live subscriptions that hold a provider id', async () => {
      const { prisma, repository } = build();

      await repository.findGatewayBoundSubscriptions('user-1');

      expect(prisma.subscription.findMany).toHaveBeenCalledWith({
        where: {
          userId: 'user-1',
          encryptedGatewaySubscriptionId: { not: null },
          status: { in: LIVE_SUBSCRIPTION_STATUSES },
        },
        take: 500,
      });
    });
  });

  describe('deleteNonLedgerData', () => {
    it('deletes sessions, quotes, idempotency records and methods scoped by the user id', async () => {
      const { prisma, repository } = build();

      const counts = await repository.deleteNonLedgerData('user-1');

      for (const [model, id] of [
        [prisma.checkoutSession, 'c1'],
        [prisma.prorationQuote, 'q1'],
        [prisma.idempotencyRecord, 'i1'],
        [prisma.paymentMethod, 'm1'],
      ] as const) {
        expect(model.findMany).toHaveBeenCalledWith({
          where: { userId: 'user-1' },
          select: { id: true },
          take: 500,
        });
        expect(model.deleteMany).toHaveBeenCalledWith({
          where: { userId: 'user-1', id: { in: [id] } },
        });
      }
      expect(counts.paymentMethods.removed).toBe(1);
    });

    it('deletes every outbox event whose payload names the user, pending or published', async () => {
      const { prisma, repository } = build();

      const counts = await repository.deleteNonLedgerData('user-1');

      expect(prisma.outboxEvent.findMany).toHaveBeenCalledWith({
        where: {
          raw: "(? -> 'userId') = to_jsonb(?::text)",
          values: ['<payloadJson>', 'user-1'],
        },
        select: { id: true },
        take: 500,
      });
      expect(prisma.outboxEvent.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['o1'] } } });
      expect(counts.outboxEvents.removed).toBe(1);
    });

    it('is a no-op the second time', async () => {
      const { prisma, repository } = build({
        purge: { checkout: [], quote: [], idem: [], method: [], outbox: [] },
      });

      const counts = await repository.deleteNonLedgerData('user-1');

      expect(prisma.checkoutSession.deleteMany).not.toHaveBeenCalled();
      expect(prisma.paymentMethod.deleteMany).not.toHaveBeenCalled();
      expect(prisma.outboxEvent.deleteMany).not.toHaveBeenCalled();
      expect(counts.checkoutSessions).toEqual({ removed: 0, exhausted: false });
    });

    it('propagates a failure, and the retry finishes the work', async () => {
      const { prisma, repository } = build();
      prisma.paymentMethod.deleteMany.mockRejectedValueOnce(new Error('db down'));
      await expect(repository.deleteNonLedgerData('user-1')).rejects.toThrow('db down');

      prisma.paymentMethod.findMany.mockResolvedValueOnce([{ id: 'm1' }]);
      const counts = await repository.deleteNonLedgerData('user-1');

      expect(counts.paymentMethods.removed).toBe(1);
    });
  });

  describe('anonymiseLedger', () => {
    it('opens the erasure window, then rewrites only the user rows in one transaction', async () => {
      const { prisma, tx, repository } = build();

      await repository.anonymiseLedger('user-1', 'erased:abc');

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
      expect(tx.invoiceDelivery.deleteMany).toHaveBeenCalledWith({
        where: { invoice: { userId: 'user-1' } },
      });
      expect(tx.invoice.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
        data: { userId: 'erased:abc' },
      });
      expect(tx.paymentTransaction.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
        data: { userId: 'erased:abc' },
      });
    });

    it('keeps the amounts: no money, currency, tax or date column is ever written', async () => {
      const { tx, repository } = build();

      await repository.anonymiseLedger('user-1', 'erased:abc');

      const forbidden = [
        'amountMinor',
        'totalMinor',
        'taxMinor',
        'subtotalMinor',
        'currency',
        'number',
        'issuedAt',
        'paidAt',
        'amountPaidMinor',
        'providerTransactionId',
        'capturedAt',
      ];
      for (const model of [tx.invoice, tx.paymentTransaction, tx.refund, tx.subscription]) {
        for (const call of model.updateMany.mock.calls) {
          for (const column of forbidden) {
            expect(Object.keys(call[0].data)).not.toContain(column);
          }
        }
      }
    });

    it('strips the personal fields of refunds, subscriptions and the billing customer', async () => {
      const { tx, repository } = build();

      await repository.anonymiseLedger('user-1', 'erased:abc');

      expect(tx.refund.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
        data: { userId: 'erased:abc', reason: 'ACCOUNT_ERASED' },
      });
      expect(tx.refund.updateMany).toHaveBeenCalledWith({
        where: { requestedByUserId: 'user-1' },
        data: { requestedByUserId: 'erased:abc' },
      });
      expect(tx.subscription.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
        data: {
          userId: 'erased:abc',
          uniqueActiveKey: null,
          encryptedGatewaySubscriptionId: null,
          gatewaySubscriptionLookupHash: null,
        },
      });
      expect(tx.billingCustomer.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
        data: {
          userId: 'erased:abc',
          encryptedGatewayCustomerId: null,
          billingEmail: null,
          status: 'ERASED',
        },
      });
    });

    it('forgets an admin account in the settings registry in the same transaction, and keeps the change', async () => {
      const { tx, repository } = build();

      await repository.anonymiseLedger('user-1', 'erased:abc');

      expect(tx.tunableSettingHistory.updateMany).toHaveBeenCalledWith({
        where: { actorUserId: 'user-1' },
        data: { actorUserId: null },
      });
      expect(tx.tunableSetting.updateMany).toHaveBeenCalledWith({
        where: { updatedByUserId: 'user-1' },
        data: { updatedByUserId: null },
      });
      // only the actor column is written: no key, value, version, reason or time
      for (const model of [tx.tunableSettingHistory, tx.tunableSetting]) {
        for (const call of model.updateMany.mock.calls) {
          expect(Object.keys(call[0].data)).toHaveLength(1);
        }
      }
    });

    it('ends live subscriptions so nothing renews, and stamps the cancel date once', async () => {
      const { tx, repository } = build();

      await repository.anonymiseLedger('user-1', 'erased:abc');

      const calls = tx.subscription.updateMany.mock.calls.map((call) => call[0]);
      const stamp = calls.find((call) => 'cancelledAt' in call.data);
      const end = calls.find((call) => call.data.status === SubscriptionStatus.CANCELLED);
      expect(stamp?.where).toEqual({
        userId: 'user-1',
        status: { in: LIVE_SUBSCRIPTION_STATUSES },
        cancelledAt: null,
      });
      expect(end?.where).toEqual({ userId: 'user-1', status: { in: LIVE_SUBSCRIPTION_STATUSES } });
      expect(end?.data).toMatchObject({ cancelAtPeriodEnd: false, gracePeriodEndsAt: null });
    });

    it('reports the rows rewritten, and zero on a second run', async () => {
      const first = build({ tx: buildTx(2) });
      await expect(first.repository.anonymiseLedger('user-1', 'erased:abc')).resolves.toMatchObject(
        {
          invoices: 2,
          transactions: 2,
          subscriptions: 2,
          billingCustomers: 2,
          invoiceDeliveriesDeleted: 2,
        },
      );

      const second = build({ tx: buildTx(0) });
      await expect(
        second.repository.anonymiseLedger('user-1', 'erased:abc'),
      ).resolves.toMatchObject({ invoices: 0, transactions: 0, refunds: 0, subscriptions: 0 });
    });

    it('propagates a failure: the transaction is the only unit, nothing is half written', async () => {
      const { tx, repository } = build();
      tx.refund.updateMany.mockRejectedValueOnce(new Error('trigger refused'));

      await expect(repository.anonymiseLedger('user-1', 'erased:abc')).rejects.toThrow(
        'trigger refused',
      );
    });
  });
});
