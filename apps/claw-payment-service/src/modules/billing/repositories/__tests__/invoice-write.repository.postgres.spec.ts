import { InvoiceLineKind, InvoiceStatus } from '@claw/shared-types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { uid } from '../../../../infrastructure/database/prisma/__tests__/support/money-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { type CreateInvoiceInput } from '../../types/billing-record.types';
import { InvoiceWriteRepository } from '../invoice-write.repository';

describe.skipIf(!specDatabaseUrl)('InvoiceWriteRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  const repository = new InvoiceWriteRepository();

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
  });

  afterAll(async () => close());

  const input = (overrides: Partial<CreateInvoiceInput> = {}): CreateInvoiceInput => ({
    userId: uid('user'),
    recipientEmail: 'buyer@example.com',
    subscriptionId: null,
    currency: 'USD',
    periodStart: null,
    periodEnd: null,
    amountPaidMinor: 1999,
    lines: [
      {
        kind: InvoiceLineKind.SUBSCRIPTION,
        description: 'Pro',
        quantity: 1,
        amountMinor: 1999,
        sortOrder: 0,
      },
    ],
    ...overrides,
  });

  const issue = (data: CreateInvoiceInput): ReturnType<InvoiceWriteRepository['create']> =>
    prisma.transaction((tx) => repository.create(tx, data));

  const linesOf = async (invoiceId: string): Promise<number[]> =>
    (await prisma.orm.public.InvoiceLine.where({ invoiceId }).all()).map(
      (line) => line.amountMinor,
    );

  it('issues a paid invoice with its lines and one delivery', async () => {
    const invoice = await issue(input());

    expect(invoice).toMatchObject({
      status: InvoiceStatus.PAID,
      subtotalMinor: 1999,
      totalMinor: 1999,
      amountPaidMinor: 1999,
    });
    expect(invoice.paidAt).toBeInstanceOf(Date);
    expect(invoice.number).toMatch(/^CLAW-\d{8}$/);
    expect(await linesOf(invoice.id)).toEqual([1999]);
    expect(
      await prisma.orm.public.InvoiceDelivery.where({ invoiceId: invoice.id }).all(),
    ).toMatchObject([{ recipientEmail: 'buyer@example.com', attempts: 0 }]);
  });

  it('leaves an unpaid or empty invoice open and schedules no delivery without a recipient', async () => {
    const unpaid = await issue(input({ amountPaidMinor: 0, recipientEmail: null }));
    const empty = await issue(input({ lines: [], recipientEmail: null }));

    expect(unpaid).toMatchObject({ status: InvoiceStatus.OPEN, paidAt: null });
    expect(empty).toMatchObject({ status: InvoiceStatus.OPEN, totalMinor: 0 });
    expect(await linesOf(empty.id)).toEqual([]);
    expect(await prisma.orm.public.InvoiceDelivery.where({ invoiceId: unpaid.id }).all()).toEqual(
      [],
    );
  });

  it('accumulates refunds on the invoice and ignores an unknown one', async () => {
    const { id } = await issue(input());
    const stored = async (): Promise<unknown> => prisma.orm.public.Invoice.where({ id }).first();

    await repository.applyRefund(prisma, id, 999);
    expect(await stored()).toMatchObject({
      amountRefundedMinor: 999,
      status: InvoiceStatus.PARTIALLY_REFUNDED,
    });
    await repository.applyRefund(prisma, id, 1000);
    expect(await stored()).toMatchObject({
      amountRefundedMinor: 1999,
      status: InvoiceStatus.REFUNDED,
    });
    await expect(repository.applyRefund(prisma, uid('invoice'), 1)).resolves.toBeUndefined();
  });
});
