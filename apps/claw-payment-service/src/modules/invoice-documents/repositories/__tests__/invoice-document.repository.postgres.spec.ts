import { InvoiceLineKind, InvoiceStatus } from '@claw/shared-types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { InvoiceDeliveryStatus } from '../../../../generated/prisma';
import { uid } from '../../../../infrastructure/database/prisma/__tests__/support/money-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { InvoiceDocumentRepository } from '../invoice-document.repository';

const PAST = new Date('1971-01-01T00:00:00.000Z');

describe.skipIf(!specDatabaseUrl)('InvoiceDocumentRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let repository: InvoiceDocumentRepository;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new InvoiceDocumentRepository(prisma);
  });

  afterAll(async () => close());

  const invoice = async (): Promise<{ id: string; userId: string; number: string }> => {
    const userId = uid('user');
    const row = await prisma.orm.public.Invoice.create({
      number: uid('DOC'),
      userId,
      status: InvoiceStatus.PAID,
      currency: 'USD',
      subtotalMinor: 3,
      totalMinor: 3,
    });
    for (const sortOrder of [1, 0]) {
      await prisma.orm.public.InvoiceLine.create({
        invoiceId: row.id,
        kind: InvoiceLineKind.SUBSCRIPTION,
        description: 'line',
        amountMinor: sortOrder + 1,
        sortOrder,
      });
    }
    return { id: row.id, userId, number: row.number };
  };

  const delivery = async (availableAt: Date): Promise<{ id: string; number: string }> => {
    const owner = await invoice();
    const row = await prisma.orm.public.InvoiceDelivery.create({
      invoiceId: owner.id,
      recipientEmail: 'buyer@example.com',
      availableAt,
    });
    return { id: row.id, number: owner.number };
  };

  const read = (id: string): Promise<unknown> =>
    prisma.orm.public.InvoiceDelivery.where({ id }).first();

  it('reads an invoice with ordered lines, only for its owner', async () => {
    const { id, userId } = await invoice();

    const owned = await repository.findOwnedWithLines(userId, id);
    expect(owned?.lines.map((line) => line.sortOrder)).toEqual([0, 1]);
    expect(await repository.findOwnedWithLines(uid('user'), id)).toBeNull();
    expect((await repository.findByIdWithLines(id))?.lines).toHaveLength(2);
    expect(await repository.findByIdWithLines(uid('invoice'))).toBeNull();
  });

  it('lists due deliveries and settles or retries them', async () => {
    const due = await delivery(PAST);
    const later = await delivery(new Date('2999-01-01T00:00:00.000Z'));

    const listed = await repository.listDue(100, new Date('1972-01-01T00:00:00.000Z'));
    expect(listed.map((row) => row.id)).toEqual([due.id]);
    expect(listed[0]?.invoice.number).toBe(due.number);

    const retryAt = new Date('2999-02-02T00:00:00.000Z');
    await repository.markFailed(due.id, 1, 2, retryAt, 'SMTP');
    expect(await read(due.id)).toMatchObject({
      status: InvoiceDeliveryStatus.PENDING,
      attempts: 1,
      availableAt: retryAt,
      lastErrorCode: 'SMTP',
    });
    await repository.markFailed(due.id, 2, 2, retryAt, 'SMTP');
    expect(await read(due.id)).toMatchObject({ status: InvoiceDeliveryStatus.FAILED });
    const deliveredAt = new Date('2026-03-03T03:03:03.003Z');
    await repository.markDelivered(later.id, deliveredAt);
    expect(await read(later.id)).toMatchObject({
      status: InvoiceDeliveryStatus.DELIVERED,
      deliveredAt,
      lastErrorCode: null,
    });
    await expect(repository.markDelivered(uid('d'), deliveredAt)).rejects.toThrow(
      'InvoiceDelivery',
    );
    await expect(repository.markFailed(uid('d'), 1, 2, retryAt, 'x')).rejects.toThrow(
      'InvoiceDelivery',
    );
  });
});
