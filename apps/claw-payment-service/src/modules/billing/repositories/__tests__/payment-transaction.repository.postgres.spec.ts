import {
  BillingGateway,
  PaymentTransactionStatus,
  PaymentTransactionType,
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
import { type RecordTransactionInput } from '../../types/billing-record.types';
import { PaymentTransactionRepository } from '../payment-transaction.repository';

describe.skipIf(!specDatabaseUrl)('PaymentTransactionRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let repository: PaymentTransactionRepository;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new PaymentTransactionRepository(prisma);
  });

  afterAll(async () => close());

  const input = (overrides: Partial<RecordTransactionInput> = {}): RecordTransactionInput => ({
    userId: uid('user'),
    subscriptionId: null,
    checkoutSessionId: null,
    gateway: BillingGateway.PAYPAL,
    type: PaymentTransactionType.CHARGE,
    status: PaymentTransactionStatus.CAPTURED,
    amountMinor: 1999,
    currency: 'USD',
    providerAmountMinor: 100_001,
    providerCurrency: 'EGP',
    providerTransactionId: uid('ptx'),
    providerOrderId: null,
    idempotencyKey: uid('idem'),
    priceSnapshot: { planSlug: 'pro', amountMinor: 1999 },
    fxSnapshot: null,
    capturedAt: new Date('2026-03-04T05:06:07.008Z'),
    refundedAt: null,
    reversesTransactionId: null,
    ...overrides,
  });

  it('records a movement with its amounts, instants and snapshot unchanged', async () => {
    const sent = input();
    const row = await repository.record(prisma, sent);

    const stored = await repository.findById(row.id);
    expect(stored).toMatchObject({
      amountMinor: 1999,
      providerAmountMinor: 100_001,
      priceSnapshotJson: { planSlug: 'pro', amountMinor: 1999 },
      fxSnapshotJson: null,
      capturedAt: sent.capturedAt,
    });
    expect(
      (await repository.findByProviderTransactionId(sent.gateway, sent.providerTransactionId ?? ''))
        ?.id,
    ).toBe(row.id);
    expect(await repository.findByProviderTransactionId('PAYMOB', uid('ptx'))).toBeNull();
    await expect(
      repository.record(prisma, input({ providerTransactionId: sent.providerTransactionId })),
    ).rejects.toThrow('duplicate key');
  });

  it('keeps the first row of a refused capture however often it is written', async () => {
    const refused = {
      userId: uid('user'),
      checkoutSessionId: null as unknown as string,
      gateway: BillingGateway.PAYPAL,
      amountMinor: 500,
      currency: 'USD',
      providerTransactionId: uid('ptx'),
      providerOrderId: null,
      failureCode: 'REFUSED',
    };

    const first = await repository.recordRefusedCapture(refused);
    const second = await repository.recordRefusedCapture({ ...refused, amountMinor: 999 });

    expect(second.id).toBe(first.id);
    expect(second).toMatchObject({
      amountMinor: 500,
      providerAmountMinor: 500,
      failureCode: 'REFUSED',
      status: PaymentTransactionStatus.CAPTURED,
    });
  });

  it('finds the newest charge of a subscription and lists only the owner rows', async () => {
    const { id: subscriptionId } = await subscriptionRow(prisma);
    const userId = uid('user');
    const at = (day: number): Date => new Date(Date.UTC(2026, 0, day));
    const older = await chargeRow(prisma, { userId, subscriptionId, createdAt: at(1) });
    const newer = await chargeRow(prisma, {
      userId,
      subscriptionId,
      type: PaymentTransactionType.RENEWAL,
      createdAt: at(2),
    });
    const refund = await chargeRow(prisma, {
      userId,
      subscriptionId,
      type: PaymentTransactionType.REFUND,
      createdAt: at(3),
    });
    await chargeRow(prisma);

    expect((await repository.findLatestChargeForSubscription(subscriptionId))?.id).toBe(newer.id);
    expect(await repository.findLatestChargeForSubscription(uid('s'))).toBeNull();
    expect((await repository.listForUser(userId, 2)).map((row) => row.id)).toEqual([
      refund.id,
      newer.id,
    ]);
    expect((await repository.listForUser(userId, 10)).at(-1)?.id).toBe(older.id);
  });

  it('counts by type', async () => {
    const type = uid('type') as PaymentTransactionType;
    await chargeRow(prisma, { type });
    await chargeRow(prisma, { type });

    expect(await repository.countByType(type)).toBe(2);
  });

  it('lists open transactions oldest first with their checkout session', async () => {
    const at = (year: number): Date => new Date(Date.UTC(year, 0, 1));
    const pending = await chargeRow(prisma, {
      status: PaymentTransactionStatus.PENDING,
      createdAt: at(1971),
    });
    const unresolved = await chargeRow(prisma, {
      status: PaymentTransactionStatus.UNRESOLVED,
      createdAt: at(1972),
    });
    const captured = await chargeRow(prisma, { createdAt: at(1970) });

    const listed = await repository.listNonTerminalForReconciliation(1000);
    const ids = listed
      .map((row) => row.id)
      .filter((id) => [pending.id, unresolved.id, captured.id].includes(id));

    expect(ids).toEqual([pending.id, unresolved.id]);
    expect(listed.find((row) => row.id === pending.id)?.checkoutSession).toBeNull();
    expect(await repository.countNonTerminalForReconciliation()).toBeGreaterThanOrEqual(2);
  });
});
