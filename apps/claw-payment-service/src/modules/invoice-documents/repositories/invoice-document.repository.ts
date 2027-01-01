import { requireRow, withRelation } from '@claw/shared-utilities';
import { Injectable, Logger } from '@nestjs/common';

import { InvoiceDeliveryStatus } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  type InvoiceDeliveryCandidate,
  type InvoiceWithLines,
} from '../types/invoice-document.types';

@Injectable()
export class InvoiceDocumentRepository {
  private readonly logger = new Logger(InvoiceDocumentRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  async findOwnedWithLines(userId: string, invoiceId: string): Promise<InvoiceWithLines | null> {
    this.logger.debug(`findOwnedWithLines: user=${userId} invoice=${invoiceId}`);
    return this.prisma.orm.public.Invoice.where({ id: invoiceId, userId })
      .include('lines', (lines) => lines.orderBy((line) => line.sortOrder.asc()))
      .first();
  }

  async findByIdWithLines(invoiceId: string): Promise<InvoiceWithLines | null> {
    this.logger.debug(`findByIdWithLines: invoice=${invoiceId}`);
    return this.prisma.orm.public.Invoice.where({ id: invoiceId })
      .include('lines', (lines) => lines.orderBy((line) => line.sortOrder.asc()))
      .first();
  }

  async listDue(limit: number, now: Date): Promise<InvoiceDeliveryCandidate[]> {
    const due = await this.prisma.orm.public.InvoiceDelivery.where({
      status: InvoiceDeliveryStatus.PENDING,
    })
      .where((delivery) => delivery.availableAt.lte(now))
      .include('invoice', (invoice) => invoice.select('number'))
      .orderBy((delivery) => delivery.createdAt.asc())
      .limit(limit)
      .all();
    return due.map((row) => withRelation(row, 'invoice'));
  }

  async markDelivered(id: string, deliveredAt: Date): Promise<void> {
    requireRow(
      await this.prisma.orm.public.InvoiceDelivery.where({ id }).updateFirst({
        status: InvoiceDeliveryStatus.DELIVERED,
        deliveredAt,
        lastErrorCode: null,
      }),
      'InvoiceDelivery',
    );
  }

  async markFailed(
    id: string,
    attempts: number,
    maxAttempts: number,
    retryAt: Date,
    errorCode: string,
  ): Promise<void> {
    requireRow(
      await this.prisma.orm.public.InvoiceDelivery.where({ id }).updateFirst({
        status:
          attempts >= maxAttempts ? InvoiceDeliveryStatus.FAILED : InvoiceDeliveryStatus.PENDING,
        attempts,
        availableAt: retryAt,
        lastErrorCode: errorCode,
      }),
      'InvoiceDelivery',
    );
  }
}
