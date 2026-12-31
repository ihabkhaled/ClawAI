import { type Mock, vi } from 'vitest';
import { InvoiceStatus } from '@claw/shared-types';

import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import {
  INVOICE_LIST_LIMIT,
  PAID_INVOICE_SCAN_LIMIT,
} from '../../constants/subscriptions.constants';
import { InvoiceRepository } from '../invoice.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

type InvoiceDelegate = {
  findMany: Mock;
  findFirst: Mock;
};

function buildPrisma(): { prisma: PrismaService; invoice: InvoiceDelegate } {
  const invoice: InvoiceDelegate = {
    findMany: vi.fn(async () => []),
    findFirst: vi.fn(async () => null),
  };
  return { prisma: prismaDouble({ invoice }), invoice };
}

describe('InvoiceRepository', () => {
  let invoice: InvoiceDelegate;
  let repository: InvoiceRepository;

  beforeEach(() => {
    const built = buildPrisma();
    invoice = built.invoice;
    repository = new InvoiceRepository(built.prisma);
  });

  describe('listForUser', () => {
    it('scopes by userId at the query and bounds the result', async () => {
      await repository.listForUser('user_1');
      expect(invoice.findMany).toHaveBeenCalledWith({
        where: { userId: 'user_1' },
        orderBy: { issuedAt: 'desc' },
        take: INVOICE_LIST_LIMIT,
      });
    });

    it('honours a caller-supplied cap', async () => {
      await repository.listForUser('user_1', 24);
      expect(invoice.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ take: 24, where: { userId: 'user_1' } }),
      );
    });
  });

  describe('listPaidForUser', () => {
    it('filters to PAID at the query, not after the bound is applied', async () => {
      // Taking 600 rows and dropping the unpaid ones afterwards would sum a
      // truncated set and understate what the customer paid.
      await repository.listPaidForUser('user_1');
      expect(invoice.findMany).toHaveBeenCalledWith({
        where: { userId: 'user_1', status: InvoiceStatus.PAID },
        orderBy: { issuedAt: 'desc' },
        take: PAID_INVOICE_SCAN_LIMIT,
      });
    });

    it('honours a caller-supplied cap', async () => {
      await repository.listPaidForUser('user_1', 5);
      expect(invoice.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 5 }));
    });

    it('returns an empty list rather than throwing for a user with no invoices', async () => {
      await expect(repository.listPaidForUser('user_none')).resolves.toEqual([]);
    });
  });

  describe('findOwned', () => {
    it('never looks an invoice up by id alone', async () => {
      await repository.findOwned('user_1', 'inv_1');
      expect(invoice.findFirst).toHaveBeenCalledWith({ where: { id: 'inv_1', userId: 'user_1' } });
    });
  });
});
