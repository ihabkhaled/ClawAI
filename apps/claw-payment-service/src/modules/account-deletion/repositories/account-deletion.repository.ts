import { Injectable } from '@nestjs/common';
import { SubscriptionStatus } from '@claw/shared-types';

import { type Subscription } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  ACCOUNT_DELETION_BATCH_SIZE,
  ACCOUNT_DELETION_MAX_BATCHES,
  ACCOUNT_DELETION_MAX_GATEWAY_CANCELS,
  ACCOUNT_ERASURE_SETTING,
  ACCOUNT_ERASURE_TRANSACTION_TIMEOUT_MS,
  ERASED_BILLING_CUSTOMER_STATUS,
  ERASED_REFUND_REASON,
  LIVE_SUBSCRIPTION_STATUSES,
} from '../constants/account-deletion.constants';
import {
  type LedgerAnonymisationCounts,
  type NonLedgerPurgeCounts,
} from '../types/account-deletion.types';
import { purgeInBatches } from '../utilities/purge-in-batches.utility';

@Injectable()
export class AccountDeletionRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Live subscriptions that still hold a provider id, read before anything is anonymised. */
  async findGatewayBoundSubscriptions(userId: string): Promise<Subscription[]> {
    return this.prisma.subscription.findMany({
      where: {
        userId,
        encryptedGatewaySubscriptionId: { not: null },
        status: { in: LIVE_SUBSCRIPTION_STATUSES },
      },
      take: ACCOUNT_DELETION_MAX_GATEWAY_CANCELS,
    });
  }

  /**
   * Deletes what no law asks us to keep: checkout sessions, proration quotes, idempotency records
   * (with their replayable responses), vaulted payment methods (soft-deleted ones too) and every
   * outbox event that carries the user id (pending or published). Bounded batches, every find
   * scoped by the user id, so a second run finds nothing.
   */
  async deleteNonLedgerData(userId: string): Promise<NonLedgerPurgeCounts> {
    const batch = ACCOUNT_DELETION_BATCH_SIZE;
    const cap = ACCOUNT_DELETION_MAX_BATCHES;
    const checkoutSessions = await purgeInBatches(
      async (take) =>
        (
          await this.prisma.checkoutSession.findMany({
            where: { userId },
            select: { id: true },
            take,
          })
        ).map((row) => row.id),
      async (ids) =>
        (await this.prisma.checkoutSession.deleteMany({ where: { userId, id: { in: ids } } }))
          .count,
      batch,
      cap,
    );
    const prorationQuotes = await purgeInBatches(
      async (take) =>
        (
          await this.prisma.prorationQuote.findMany({
            where: { userId },
            select: { id: true },
            take,
          })
        ).map((row) => row.id),
      async (ids) =>
        (await this.prisma.prorationQuote.deleteMany({ where: { userId, id: { in: ids } } })).count,
      batch,
      cap,
    );
    const idempotencyRecords = await purgeInBatches(
      async (take) =>
        (
          await this.prisma.idempotencyRecord.findMany({
            where: { userId },
            select: { id: true },
            take,
          })
        ).map((row) => row.id),
      async (ids) =>
        (await this.prisma.idempotencyRecord.deleteMany({ where: { userId, id: { in: ids } } }))
          .count,
      batch,
      cap,
    );
    const paymentMethods = await purgeInBatches(
      async (take) =>
        (
          await this.prisma.paymentMethod.findMany({
            where: { userId },
            select: { id: true },
            take,
          })
        ).map((row) => row.id),
      async (ids) =>
        (await this.prisma.paymentMethod.deleteMany({ where: { userId, id: { in: ids } } })).count,
      batch,
      cap,
    );
    const outboxEvents = await purgeInBatches(
      async (take) =>
        (
          await this.prisma.outboxEvent.findMany({
            where: { payloadJson: { path: ['userId'], equals: userId } },
            select: { id: true },
            take,
          })
        ).map((row) => row.id),
      async (ids) =>
        (await this.prisma.outboxEvent.deleteMany({ where: { id: { in: ids } } })).count,
      batch,
      cap,
    );
    return { checkoutSessions, prorationQuotes, idempotencyRecords, paymentMethods, outboxEvents };
  }

  /**
   * Keeps the invoice, transaction, refund and subscription ledger (amounts, currency, tax,
   * dates, numbers: law and accounting) and strips the person from it, atomically: the user id
   * becomes the placeholder, the billing e-mail, the gateway customer and subscription references
   * and the free-text refund reason go, and live subscriptions are ended so nothing renews.
   * The invoice trigger accepts the placeholder only inside this transaction.
   */
  async anonymiseLedger(userId: string, placeholder: string): Promise<LedgerAnonymisationCounts> {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT set_config(${ACCOUNT_ERASURE_SETTING}, 'on', true)`;
        const now = new Date();
        // Recipient e-mail of an invoice delivery is personal and has no accounting value.
        const deliveries = await tx.invoiceDelivery.deleteMany({
          where: { invoice: { userId } },
        });
        const invoices = await tx.invoice.updateMany({
          where: { userId },
          data: { userId: placeholder },
        });
        const transactions = await tx.paymentTransaction.updateMany({
          where: { userId },
          data: { userId: placeholder },
        });
        const refunds = await tx.refund.updateMany({
          where: { userId },
          data: { userId: placeholder, reason: ERASED_REFUND_REASON },
        });
        // An operator account that was deleted: the refunds it requested keep no trace of it.
        const refundsRequested = await tx.refund.updateMany({
          where: { requestedByUserId: userId },
          data: { requestedByUserId: placeholder },
        });
        await tx.subscription.updateMany({
          where: { userId, status: { in: LIVE_SUBSCRIPTION_STATUSES }, cancelledAt: null },
          data: { cancelledAt: now },
        });
        const ended = await tx.subscription.updateMany({
          where: { userId, status: { in: LIVE_SUBSCRIPTION_STATUSES } },
          data: {
            status: SubscriptionStatus.CANCELLED,
            cancelAtPeriodEnd: false,
            gracePeriodEndsAt: null,
            scheduledPlanId: null,
            scheduledPlanSlug: null,
            scheduledPlanPriceVersionId: null,
            scheduledAmountMinor: null,
            scheduledBillingInterval: null,
            scheduledEffectiveAt: null,
            scheduledChangeReason: null,
            version: { increment: 1 },
          },
        });
        const subscriptions = await tx.subscription.updateMany({
          where: { userId },
          data: {
            userId: placeholder,
            uniqueActiveKey: null,
            encryptedGatewaySubscriptionId: null,
            gatewaySubscriptionLookupHash: null,
          },
        });
        const billingCustomers = await tx.billingCustomer.updateMany({
          where: { userId },
          data: {
            userId: placeholder,
            encryptedGatewayCustomerId: null,
            billingEmail: null,
            status: ERASED_BILLING_CUSTOMER_STATUS,
          },
        });
        // An admin who edited a setting: the registry keeps the change, not the account (the same end state as
        // auth's ON DELETE SET NULL). The history stays append-only otherwise.
        await tx.tunableSettingHistory.updateMany({
          where: { actorUserId: userId },
          data: { actorUserId: null },
        });
        await tx.tunableSetting.updateMany({
          where: { updatedByUserId: userId },
          data: { updatedByUserId: null },
        });
        return {
          invoices: invoices.count,
          invoiceDeliveriesDeleted: deliveries.count,
          transactions: transactions.count,
          refunds: refunds.count,
          refundsRequestedByUser: refundsRequested.count,
          subscriptions: subscriptions.count,
          subscriptionsEnded: ended.count,
          billingCustomers: billingCustomers.count,
        };
      },
      { timeout: ACCOUNT_ERASURE_TRANSACTION_TIMEOUT_MS },
    );
  }
}
