import { and } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';
import { SubscriptionStatus } from '@claw/shared-types';

import { type Subscription } from '../../../generated/prisma';
import { outboxEventsOfUser } from '../../outbox/utilities/outbox-events-of-user.utility';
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
    return this.prisma.orm.public.Subscription.where({ userId })
      .where((subscription) =>
        and(
          subscription.encryptedGatewaySubscriptionId.isNotNull(),
          subscription.status.in(LIVE_SUBSCRIPTION_STATUSES),
        ),
      )
      .limit(ACCOUNT_DELETION_MAX_GATEWAY_CANCELS)
      .all();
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
          await this.prisma.orm.public.CheckoutSession.where({ userId })
            .select('id')
            .limit(take)
            .all()
        ).map((row) => row.id),
      async (ids) =>
        this.prisma.orm.public.CheckoutSession.where({ userId })
          .where((session) => session.id.in(ids))
          .deleteAndCount(),
      batch,
      cap,
    );
    const prorationQuotes = await purgeInBatches(
      async (take) =>
        (
          await this.prisma.orm.public.ProrationQuote.where({ userId })
            .select('id')
            .limit(take)
            .all()
        ).map((row) => row.id),
      async (ids) =>
        this.prisma.orm.public.ProrationQuote.where({ userId })
          .where((quote) => quote.id.in(ids))
          .deleteAndCount(),
      batch,
      cap,
    );
    const idempotencyRecords = await purgeInBatches(
      async (take) =>
        (
          await this.prisma.orm.public.IdempotencyRecord.where({ userId })
            .select('id')
            .limit(take)
            .all()
        ).map((row) => row.id),
      async (ids) =>
        this.prisma.orm.public.IdempotencyRecord.where({ userId })
          .where((record) => record.id.in(ids))
          .deleteAndCount(),
      batch,
      cap,
    );
    const paymentMethods = await purgeInBatches(
      async (take) =>
        (
          await this.prisma.orm.public.PaymentMethod.where({ userId })
            .select('id')
            .limit(take)
            .all()
        ).map((row) => row.id),
      async (ids) =>
        this.prisma.orm.public.PaymentMethod.where({ userId })
          .where((method) => method.id.in(ids))
          .deleteAndCount(),
      batch,
      cap,
    );
    const outboxEvents = await purgeInBatches(
      async (take) =>
        (await outboxEventsOfUser(this.prisma.orm, userId).select('id').limit(take).all()).map(
          (row) => row.id,
        ),
      async (ids) =>
        this.prisma.orm.public.OutboxEvent.where((event) => event.id.in(ids)).deleteAndCount(),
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
    return this.prisma.transaction(
      async (tx) => {
        await tx.query(
          tx.raw.sql`SELECT set_config(${ACCOUNT_ERASURE_SETTING}, 'on', true) AS "setting"`
            .returnsRow({ setting: 'pg/text@1' })
            .build(),
        );
        const now = new Date();
        // Recipient e-mail of an invoice delivery is personal and has no accounting value.
        const deliveries = await tx.orm.public.InvoiceDelivery.where((delivery) =>
          delivery.invoice.some({ userId }),
        ).deleteAndCount();
        const invoices = await tx.orm.public.Invoice.where({ userId }).updateAndCount({
          userId: placeholder,
        });
        const transactions = await tx.orm.public.PaymentTransaction.where({
          userId,
        }).updateAndCount({ userId: placeholder });
        const refunds = await tx.orm.public.Refund.where({ userId }).updateAndCount({
          userId: placeholder,
          reason: ERASED_REFUND_REASON,
        });
        // An operator account that was deleted: the refunds it requested keep no trace of it.
        const refundsRequested = await tx.orm.public.Refund.where({
          requestedByUserId: userId,
        }).updateAndCount({ requestedByUserId: placeholder });
        await tx.orm.public.Subscription.where({ userId, cancelledAt: null })
          .where((subscription) => subscription.status.in(LIVE_SUBSCRIPTION_STATUSES))
          .updateAndCount({ cancelledAt: now });
        const ended = await tx.orm.public.Subscription.where({ userId })
          .where((subscription) => subscription.status.in(LIVE_SUBSCRIPTION_STATUSES))
          .updateAndCount((subscription, { fns }) => ({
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
            version: fns.add(subscription.version, 1),
          }));
        const subscriptions = await tx.orm.public.Subscription.where({ userId }).updateAndCount({
          userId: placeholder,
          uniqueActiveKey: null,
          encryptedGatewaySubscriptionId: null,
          gatewaySubscriptionLookupHash: null,
        });
        const billingCustomers = await tx.orm.public.BillingCustomer.where({
          userId,
        }).updateAndCount({
          userId: placeholder,
          encryptedGatewayCustomerId: null,
          billingEmail: null,
          status: ERASED_BILLING_CUSTOMER_STATUS,
        });
        // An admin who edited a setting: the registry keeps the change, not the account (the same end state as
        // auth's ON DELETE SET NULL). The history stays append-only otherwise.
        await tx.orm.public.TunableSettingHistory.where({ actorUserId: userId }).updateAndCount({
          actorUserId: null,
        });
        await tx.orm.public.TunableSetting.where({ updatedByUserId: userId }).updateAndCount({
          updatedByUserId: null,
        });
        return {
          invoices,
          invoiceDeliveriesDeleted: deliveries,
          transactions,
          refunds,
          refundsRequestedByUser: refundsRequested,
          subscriptions,
          subscriptionsEnded: ended,
          billingCustomers,
        };
      },
      { timeout: ACCOUNT_ERASURE_TRANSACTION_TIMEOUT_MS },
    );
  }
}
