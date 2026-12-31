import { requireRow } from '@claw/shared-utilities';
import { Injectable, Logger } from '@nestjs/common';
import { InvoiceStatus } from '@claw/shared-types';

import { type PrismaSession } from '../../../generated/prisma/client';
import { type Invoice } from '../../../generated/prisma';
import { sumInvoiceLines } from '../utilities/invoice-total.utility';
import { type CreateInvoiceInput } from '../types/billing-record.types';

/**
 * Writes invoices. Separate from the read-only `InvoiceRepository` because the
 * read side is user-scoped query surface and this is transactional write surface
 * — keeping them apart makes it obvious that nothing in the API layer can create
 * a billing document.
 *
 * Invoices are immutable once issued. There is deliberately no `update`: a
 * correction is a NEW invoice with compensating lines, so the original document a
 * customer already received can always be reproduced exactly.
 */
@Injectable()
export class InvoiceWriteRepository {
  private readonly logger = new Logger(InvoiceWriteRepository.name);

  async create(tx: PrismaSession, input: CreateInvoiceInput): Promise<Invoice> {
    const totals = sumInvoiceLines(input.lines);
    // PAID only when the money is already in. An invoice marked paid before
    // settlement is a document asserting something that has not happened.
    const isPaid = input.amountPaidMinor >= totals.totalMinor && totals.totalMinor > 0;
    this.logger.debug(
      `create: user=${input.userId} total=${String(totals.totalMinor)}${input.currency}`,
    );

    const { recipientEmail } = input;
    return tx.orm.public.Invoice.create({
      number: await InvoiceWriteRepository.nextNumber(tx),
      userId: input.userId,
      subscriptionId: input.subscriptionId,
      status: isPaid ? InvoiceStatus.PAID : InvoiceStatus.OPEN,
      currency: input.currency,
      subtotalMinor: totals.subtotalMinor,
      discountMinor: totals.discountMinor,
      taxMinor: totals.taxMinor,
      totalMinor: totals.totalMinor,
      amountPaidMinor: input.amountPaidMinor,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      paidAt: isPaid ? new Date() : null,
      ...(recipientEmail === null
        ? {}
        : { delivery: (delivery) => delivery.create({ recipientEmail }) }),
      // Prisma refuses a nested create of no rows.
      ...(input.lines.length === 0
        ? {}
        : {
            lines: (lines) =>
              lines.create(
                input.lines.map((line) => ({
                  kind: line.kind,
                  description: line.description,
                  quantity: line.quantity,
                  amountMinor: line.amountMinor,
                  sortOrder: line.sortOrder,
                })),
              ),
          }),
    });
  }

  /**
   * Records a refund against an existing invoice.
   *
   * The only permitted mutation, and it adds rather than rewrites: the refunded
   * total accumulates and the status moves to PARTIALLY_REFUNDED or REFUNDED. The
   * original lines are untouched, so the document still shows what was charged.
   */
  async applyRefund(tx: PrismaSession, invoiceId: string, refundMinor: number): Promise<void> {
    const invoice = await tx.orm.public.Invoice.where({ id: invoiceId }).first();
    if (invoice === null) {
      return;
    }
    const refunded = invoice.amountRefundedMinor + refundMinor;
    this.logger.log(`applyRefund: invoice=${invoiceId} refunded=${String(refunded)}`);
    requireRow(
      await tx.orm.public.Invoice.where({ id: invoiceId }).updateFirst({
        amountRefundedMinor: refunded,
        status:
          refunded >= invoice.totalMinor
            ? InvoiceStatus.REFUNDED
            : InvoiceStatus.PARTIALLY_REFUNDED,
      }),
      'Invoice',
    );
  }

  /**
   * Next human-facing invoice number.
   *
   * Derived from the row count inside the same transaction, so two concurrent
   * issues cannot both read the same count — the surrounding transaction
   * serialises them. Zero-padded and prefixed so the number is recognisable in a
   * support conversation rather than being a bare integer.
   */
  private static async nextNumber(tx: PrismaSession): Promise<string> {
    const count = (await tx.orm.public.Invoice.aggregate((agg) => ({ total: agg.count() }))).total;
    return `CLAW-${String(count + 1).padStart(8, '0')}`;
  }
}
