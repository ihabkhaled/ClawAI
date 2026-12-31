import { type Invoice, type InvoiceDelivery, type InvoiceLine } from '../../../generated/prisma';

export type InvoiceWithLines = Invoice & { lines: InvoiceLine[] };

export type InvoiceDeliveryCandidate = InvoiceDelivery & { invoice: Pick<Invoice, 'number'> };

export type RenderedInvoiceDocument = {
  bytes: Uint8Array;
  filename: string;
};
