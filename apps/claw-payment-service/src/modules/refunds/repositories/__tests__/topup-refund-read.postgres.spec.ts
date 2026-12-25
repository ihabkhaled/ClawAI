// The top-up list over a REAL PostgreSQL with every payment migration.
// Switched on like refund-races.postgres.spec.ts: PAYMENT_RACE_PG_URL, a THROWAWAY database only.
// Run it on its own: a second database spec in one vitest worker cannot build its Prisma client.
import { randomUUID } from 'node:crypto';

import { PrismaPg } from '@prisma/adapter-pg';

import { PrismaClient, RefundStatus } from '../../../../generated/prisma';
import { TopupRefundReadRepository } from '../topup-refund-read.repository';

const URL = process.env['PAYMENT_RACE_PG_URL'];

describe.skipIf(URL === undefined)('bought-credit charges on a real PostgreSQL', () => {
  let prisma: PrismaClient;
  let repository: TopupRefundReadRepository;
  // Far in the future, so the rows of this run are the first ones whatever else is in the database.
  const base = Date.UTC(2100, 0, 1) + Math.floor(Math.random() * 1_000_000_000);
  const userId = `topup-read-${randomUUID()}`;

  const insert = async (name: string, over: Record<string, unknown> = {}): Promise<string> => {
    const id = `${userId}-${name}`;
    await prisma.paymentTransaction.create({
      data: {
        id,
        userId,
        gateway: 'PAYPAL',
        type: 'CREDIT_TOPUP',
        status: 'CAPTURED',
        amountMinor: 3000,
        currency: 'USD',
        idempotencyKey: id,
        capturedAt: new Date(base),
        ...over,
      },
    });
    return id;
  };

  beforeAll(() => {
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: URL as string }) });
    repository = new TopupRefundReadRepository(prisma as never);
  });

  afterAll(async () => {
    await prisma.refund.deleteMany({ where: { userId } });
    await prisma.paymentTransaction.deleteMany({ where: { userId } });
    await prisma.$disconnect();
  });

  it('lists captured top-ups only, newest first, without repeating one across pages', async () => {
    const older = await insert('older', { capturedAt: new Date(base - 1000) });
    const twinA = await insert('twin-a');
    const twinB = await insert('twin-b');
    await insert('plan', { type: 'CHARGE' });
    await insert('failed', { status: 'FAILED', capturedAt: null });
    await prisma.refund.create({
      data: {
        paymentTransactionId: twinB,
        userId,
        requestedByUserId: 'admin-1',
        gateway: 'PAYPAL',
        status: RefundStatus.SUCCEEDED,
        amountMinor: 3000,
        currency: 'USD',
        providerAmountMinor: 3000,
        providerCurrency: 'USD',
        idempotencyKey: `${twinB}-r`,
        providerIdempotencyKey: `${twinB}-p`,
        reason: 'asked for it',
        providerRefundId: `${twinB}-gateway`,
        completedAt: new Date(base),
      },
    });

    const first = await repository.listBoughtCreditCharges(0, 2);
    const second = await repository.listBoughtCreditCharges(2, 1);

    expect(first.charges.map((charge) => charge.id)).toEqual([twinB, twinA]);
    expect(second.charges.map((charge) => charge.id)).toEqual([older]);
    // The fully refunded charge stays on the list, with its refund.
    expect(first.charges[0]?.refunds).toEqual([
      expect.objectContaining({
        amountMinor: 3000,
        status: RefundStatus.SUCCEEDED,
        automatic: false,
        failureCode: null,
      }),
    ]);
    expect(first.total).toBeGreaterThanOrEqual(3);
  });
});
