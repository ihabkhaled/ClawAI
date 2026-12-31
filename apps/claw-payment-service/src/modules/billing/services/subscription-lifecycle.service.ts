import { and } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { randomUUID } from 'node:crypto';
import {
  BillingErrorCode,
  type BillingSubscriptionUpgradedPayload,
  EntitlementGrantType,
  EventPattern,
  PaymentTransactionType,
  ProrationQuoteStatus,
  SubscriptionStatus,
} from '@claw/shared-types';

import { BillingException } from '../../../common/errors';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { OutboxRepository } from '../../outbox/repositories/outbox.repository';
import { paymentSettingsRegistry } from '../../tunable-settings/settings/payment.settings';
import { resolveUniqueActiveKey } from '../../../common/utilities/subscription-state-machine.utility';
import { BILLING_EVENT_SCHEMA_VERSION, PAYMENT_PRODUCER } from '../constants/billing.constants';
import { claimSessionCompletion } from '../utilities/claim-session-completion.utility';
import { BillingRecordService } from './billing-record.service';
import { paidTimeOverSubscription } from '../utilities/paid-time.utility';
import { isReplacedSubscription } from '../utilities/replaced-subscription.utility';
import { toPaidPeriodFields } from '../utilities/paid-period.utility';
import {
  type ActivatePlanChangeInput,
  type ActivateSubscriptionInput,
  type ActivationResult,
  type PaidPeriodFields,
  type PaidPlanChangeState,
  type ReverseSubscriptionInput,
} from '../types/subscription-lifecycle.types';
import { type PrismaSession } from '../../../generated/prisma/client';
import { type RecordedCharge } from '../types/billing-record.types';

// Commits the subscription, the checkout session and the entitlement event in
// ONE database transaction.
//
// This is the heart of the guarantee that a paid entitlement cannot exist
// without a verified payment. Publishing the event outside the transaction
// would mean a crash between commit and publish leaves a paying customer with
// no entitlement — or an event with no payment behind it. The outbox row is
// written transactionally and a separate publisher drains it, so the two can
// never disagree.
@Injectable()
export class SubscriptionLifecycleService {
  private readonly logger = new Logger(SubscriptionLifecycleService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxRepository,
    private readonly records: BillingRecordService,
    private readonly settings: CachedSettingsReader,
  ) {}

  async activateFromVerifiedPayment(input: ActivateSubscriptionInput): Promise<ActivationResult> {
    this.logger.debug(`activateFromVerifiedPayment: session=${input.checkoutSessionId}`);
    if (!input.paymentVerified) {
      // Defence in depth. The only current caller verifies first, but a future
      // one must not be able to activate simply by not checking.
      this.logger.error('activateFromVerifiedPayment: refused — payment was not verified');
      throw new BillingException(BillingErrorCode.PAYMENT_NOT_VERIFIED);
    }

    return this.prisma.transaction(async (tx) => {
      await claimSessionCompletion(tx, input.checkoutSessionId);
      const subscriptionId = await this.createActiveSubscription(tx, input);
      await this.completeCheckoutSession(tx, input, subscriptionId);
      const charge = await this.recordActivationCharge(tx, input, subscriptionId);
      await this.enqueueActivation(tx, input, subscriptionId);

      this.logger.log(
        `activateFromVerifiedPayment: subscription=${subscriptionId} ` +
          `invoice=${charge.invoiceNumber}`,
      );
      return {
        subscriptionId,
        transactionId: charge.transactionId,
        invoiceNumber: charge.invoiceNumber,
      };
    });
  }

  private async createActiveSubscription(
    tx: PrismaSession,
    input: ActivateSubscriptionInput,
  ): Promise<string> {
    await this.supersedeEndedSubscription(tx, input.userId);
    const subscription = await tx.orm.public.Subscription.create({
      userId: input.userId,
      billingCustomerId: input.billingCustomerId,
      planId: input.planId,
      planSlug: input.planSlug,
      planPriceVersionId: input.planPriceVersionId,
      gateway: input.gateway,
      status: SubscriptionStatus.ACTIVE,
      billingInterval: input.billingInterval,
      currency: input.baseCurrency,
      amountMinor: input.baseAmountMinor,
      currentPeriodStart: new Date(input.periodStartMs),
      currentPeriodEnd: new Date(input.periodEndMs),
      entitlementValidUntil: new Date(input.entitlementValidUntilMs),
      encryptedGatewaySubscriptionId: input.encryptedGatewaySubscriptionId,
      gatewaySubscriptionLookupHash: input.gatewaySubscriptionLookupHash,
      // Derived, never caller-supplied: the database-level guarantee of one
      // effective subscription per user.
      uniqueActiveKey: resolveUniqueActiveKey(SubscriptionStatus.ACTIVE, input.userId),
    });
    return subscription.id;
  }

  // A row whose paid time is over keeps the unique key until the lifecycle sweep reaches it. The
  // new payment replaces it here, in the same transaction, so nothing is taken away before it lands.
  // Its queued plan change goes with it, or it would later rewrite the plan just bought.
  // No EXPIRED event: the ACTIVATED event that follows replaces the assignment, and a revocation
  // delivered late must not undo it.
  private async supersedeEndedSubscription(tx: PrismaSession, userId: string): Promise<void> {
    // One conditional write, judged by the database on the row as it is at that moment, so a
    // concurrent write to the old row cannot make it miss and there is nothing to retry.
    const ended = await paidTimeOverSubscription(tx.orm, userId, new Date()).updateAndCount(
      (subscription, { fns }) => ({
        status: SubscriptionStatus.EXPIRED,
        uniqueActiveKey: null,
        scheduledPlanId: null,
        scheduledPlanSlug: null,
        scheduledPlanPriceVersionId: null,
        scheduledAmountMinor: null,
        scheduledBillingInterval: null,
        scheduledEffectiveAt: null,
        scheduledChangeReason: null,
        version: fns.add(subscription.version, 1),
      }),
    );
    if (ended > 0) {
      this.logger.log(`supersedeEndedSubscription: replaced an ended subscription user=${userId}`);
      return;
    }
    const holder = await tx.orm.public.Subscription.where({ uniqueActiveKey: userId }).first();
    if (holder !== null) {
      throw new BillingException(BillingErrorCode.SUBSCRIPTION_ALREADY_ACTIVE, HttpStatus.CONFLICT);
    }
  }

  private async completeCheckoutSession(
    tx: PrismaSession,
    input: ActivateSubscriptionInput,
    subscriptionId: string,
  ): Promise<void> {
    requireRow(
      await tx.orm.public.CheckoutSession.where({ id: input.checkoutSessionId }).updateFirst({
        subscriptionId,
      }),
      'CheckoutSession',
    );
  }

  // The money, recorded in the same transaction as the subscription it paid
  // for. Recorded here rather than by the caller so there is no path that
  // opens a paid subscription without also writing the charge and the invoice
  // that document it — that gap is why /billing/invoices returned nothing.
  private async recordActivationCharge(
    tx: PrismaSession,
    input: ActivateSubscriptionInput,
    subscriptionId: string,
  ): Promise<RecordedCharge> {
    return this.records.recordCharge(tx, {
      userId: input.userId,
      invoiceRecipientEmail: input.invoiceRecipientEmail,
      subscriptionId,
      checkoutSessionId: input.checkoutSessionId,
      gateway: input.gateway,
      type: PaymentTransactionType.CHARGE,
      amountMinor: input.baseAmountMinor,
      currency: input.baseCurrency,
      providerAmountMinor: input.providerAmountMinor,
      providerCurrency: input.providerCurrency,
      providerTransactionId: input.providerTransactionId,
      providerOrderId: input.providerOrderId,
      // Scoped to the checkout session: a replayed activation for the same
      // session collides on (userId, idempotencyKey) instead of double-billing.
      idempotencyKey: `charge:${input.checkoutSessionId}`,
      priceSnapshot: {
        planId: input.planId,
        planSlug: input.planSlug,
        planPriceVersionId: input.planPriceVersionId,
        billingInterval: input.billingInterval,
        amountMinor: input.baseAmountMinor,
        currency: input.baseCurrency,
      },
      fxSnapshot: null,
      periodStart: new Date(input.periodStartMs),
      periodEnd: new Date(input.periodEndMs),
      lineDescription: `${input.planSlug} — ${input.billingInterval.toLowerCase()}`,
    });
  }

  // Same transaction as the state change in the caller. This is what makes the
  // entitlement event exactly as durable as the payment itself.
  private async enqueueActivation(
    tx: PrismaSession,
    input: ActivateSubscriptionInput,
    subscriptionId: string,
  ): Promise<void> {
    await this.outbox.enqueue(tx, {
      pattern: EventPattern.BILLING_SUBSCRIPTION_ACTIVATED,
      eventId: randomUUID(),
      aggregateType: 'Subscription',
      aggregateId: subscriptionId,
      payloadJson: {
        schemaVersion: BILLING_EVENT_SCHEMA_VERSION,
        producer: PAYMENT_PRODUCER,
        userId: input.userId,
        subscriptionId,
        planId: input.planId,
        planPriceVersionId: input.planPriceVersionId,
        effectiveAt: new Date().toISOString(),
        entitlementValidUntil: new Date(input.entitlementValidUntilMs).toISOString(),
        // The same two instants createActiveSubscription wrote in this transaction.
        ...toPaidPeriodFields({
          currentPeriodStart: new Date(input.periodStartMs),
          currentPeriodEnd: new Date(input.periodEndMs),
        }),
        correlationId: input.correlationId,
        causationId: input.checkoutSessionId,
      },
    });
  }

  async activatePlanChangeFromVerifiedPayment(
    input: ActivatePlanChangeInput,
  ): Promise<ActivationResult> {
    this.logger.debug(`activatePlanChangeFromVerifiedPayment: session=${input.checkoutSessionId}`);
    if (!input.paymentVerified) {
      this.logger.error('activatePlanChangeFromVerifiedPayment: payment was not verified');
      throw new BillingException(BillingErrorCode.PAYMENT_NOT_VERIFIED);
    }
    return this.prisma.transaction(async (tx) => {
      await claimSessionCompletion(tx, input.checkoutSessionId);
      const state = await this.requirePaidPlanChange(tx, input);
      await this.applyPaidPlanChange(tx, input, state);
      const charge = await this.recordPlanChangeCharge(tx, input, state);
      await this.enqueuePaidPlanChange(tx, input, state);
      return {
        subscriptionId: state.subscription.id,
        transactionId: charge.transactionId,
        invoiceNumber: charge.invoiceNumber,
      };
    });
  }

  private async requirePaidPlanChange(
    tx: PrismaSession,
    input: ActivatePlanChangeInput,
  ): Promise<PaidPlanChangeState> {
    // One statement at a time on a transaction.
    const subscription = await tx.orm.public.Subscription.where({
      id: input.existingSubscriptionId,
    }).first();
    const quote = await tx.orm.public.ProrationQuote.where({ id: input.prorationQuoteId }).first();
    if (
      subscription === null ||
      quote === null ||
      !this.matchesPaidPlanChange(input, subscription, quote)
    ) {
      throw new BillingException(BillingErrorCode.SUBSCRIPTION_CHANGE_CONFLICT);
    }
    return { subscription, quote };
  }

  private matchesPaidPlanChange(
    input: ActivatePlanChangeInput,
    subscription: PaidPlanChangeState['subscription'],
    quote: PaidPlanChangeState['quote'],
  ): boolean {
    return (
      this.matchesPaidPlanChangeSource(input, subscription, quote) &&
      this.matchesPaidPlanChangeTarget(input, quote)
    );
  }

  private matchesPaidPlanChangeSource(
    input: ActivatePlanChangeInput,
    subscription: PaidPlanChangeState['subscription'],
    quote: PaidPlanChangeState['quote'],
  ): boolean {
    return (
      subscription.userId === input.userId &&
      subscription.uniqueActiveKey === input.userId &&
      subscription.status === SubscriptionStatus.ACTIVE &&
      quote.status === ProrationQuoteStatus.CONSUMED &&
      !quote.isScheduledForPeriodEnd &&
      quote.userId === input.userId &&
      quote.subscriptionId === subscription.id &&
      quote.currentPlanId === subscription.planId &&
      quote.currentPlanPriceVersionId === subscription.planPriceVersionId
    );
  }

  private matchesPaidPlanChangeTarget(
    input: ActivatePlanChangeInput,
    quote: PaidPlanChangeState['quote'],
  ): boolean {
    return (
      quote.targetPlanId === input.planId &&
      quote.targetPlanSlug === input.planSlug &&
      quote.targetPlanPriceVersionId === input.planPriceVersionId &&
      quote.targetBillingInterval === input.billingInterval &&
      quote.currency === input.baseCurrency &&
      quote.amountDueMinor === input.baseAmountMinor
    );
  }

  private async applyPaidPlanChange(
    tx: PrismaSession,
    input: ActivatePlanChangeInput,
    state: PaidPlanChangeState,
  ): Promise<void> {
    const updated = await tx.orm.public.Subscription.where({
      id: state.subscription.id,
      userId: input.userId,
      planId: state.subscription.planId,
      planPriceVersionId: state.subscription.planPriceVersionId,
      uniqueActiveKey: input.userId,
      version: state.subscription.version,
    }).updateAndCount((subscription, { fns }) => ({
      billingCustomerId: input.billingCustomerId,
      planId: state.quote.targetPlanId,
      planSlug: state.quote.targetPlanSlug,
      planPriceVersionId: state.quote.targetPlanPriceVersionId,
      gateway: input.gateway,
      billingInterval: state.quote.targetBillingInterval,
      currency: state.quote.currency,
      amountMinor: state.quote.targetAmountMinor,
      scheduledPlanId: null,
      scheduledPlanSlug: null,
      scheduledPlanPriceVersionId: null,
      scheduledAmountMinor: null,
      scheduledBillingInterval: null,
      scheduledEffectiveAt: null,
      scheduledChangeReason: null,
      version: fns.add(subscription.version, 1),
    }));
    if (updated === 0) {
      throw new BillingException(BillingErrorCode.SUBSCRIPTION_CHANGE_CONFLICT);
    }
    requireRow(
      await tx.orm.public.CheckoutSession.where({ id: input.checkoutSessionId }).updateFirst({
        subscriptionId: state.subscription.id,
      }),
      'CheckoutSession',
    );
  }

  private async recordPlanChangeCharge(
    tx: PrismaSession,
    input: ActivatePlanChangeInput,
    state: PaidPlanChangeState,
  ): Promise<RecordedCharge> {
    return this.records.recordCharge(tx, {
      userId: input.userId,
      invoiceRecipientEmail: input.invoiceRecipientEmail,
      subscriptionId: state.subscription.id,
      checkoutSessionId: input.checkoutSessionId,
      gateway: input.gateway,
      type: PaymentTransactionType.PRORATION_CHARGE,
      amountMinor: input.baseAmountMinor,
      currency: input.baseCurrency,
      providerAmountMinor: input.providerAmountMinor,
      providerCurrency: input.providerCurrency,
      providerTransactionId: input.providerTransactionId,
      providerOrderId: input.providerOrderId,
      idempotencyKey: `charge:${input.checkoutSessionId}`,
      priceSnapshot: {
        planId: input.planId,
        planSlug: input.planSlug,
        planPriceVersionId: input.planPriceVersionId,
        billingInterval: input.billingInterval,
        amountMinor: state.quote.targetAmountMinor,
        currency: input.baseCurrency,
      },
      fxSnapshot: null,
      periodStart: state.subscription.currentPeriodStart,
      periodEnd: state.subscription.currentPeriodEnd,
      lineDescription: `${input.planSlug} â€” prorated upgrade`,
    });
  }

  private async enqueuePaidPlanChange(
    tx: PrismaSession,
    input: ActivatePlanChangeInput,
    state: PaidPlanChangeState,
  ): Promise<void> {
    const eventId = randomUUID();
    const effectiveAt = new Date().toISOString();
    const payload: BillingSubscriptionUpgradedPayload & PaidPeriodFields = {
      ...toPaidPeriodFields(state.subscription),
      eventId,
      schemaVersion: BILLING_EVENT_SCHEMA_VERSION,
      producer: PAYMENT_PRODUCER,
      userId: input.userId,
      subscriptionId: state.subscription.id,
      planId: input.planId,
      planSlug: input.planSlug,
      planPriceVersionId: input.planPriceVersionId,
      grantType: EntitlementGrantType.PAID_SUBSCRIPTION,
      effectiveAt,
      entitlementValidUntil: state.subscription.entitlementValidUntil.toISOString(),
      correlationId: input.correlationId,
      causationId: input.checkoutSessionId,
      occurredAt: effectiveAt,
      previousPlanId: state.subscription.planId,
      previousPlanSlug: state.subscription.planSlug,
      previousPlanPriceVersionId: state.subscription.planPriceVersionId,
      prorationAmountMinor: input.baseAmountMinor,
      currency: input.baseCurrency,
    };
    await this.outbox.enqueue(tx, {
      pattern: EventPattern.BILLING_SUBSCRIPTION_UPGRADED,
      eventId,
      aggregateType: 'Subscription',
      aggregateId: state.subscription.id,
      payloadJson: payload,
    });
  }

  /**
   * Reverses money and revokes the entitlement it paid for, atomically.
   *
   * One transaction covering three things: the compensating transaction row, the
   * refunded invoice, and the subscription status plus its entitlement event. A
   * refund recorded without the revocation leaves someone using a paid plan they
   * were refunded for; a revocation without the record leaves an unexplained loss
   * of access. Neither half is acceptable on its own.
   *
   * Returns false when the provider transaction was already recorded, so a
   * redelivered refund webhook is a no-op rather than a second reversal.
   */
  async reverseAndRevoke(input: ReverseSubscriptionInput): Promise<boolean> {
    this.logger.warn(`reverseAndRevoke: subscription=${input.subscriptionId} type=${input.type}`);
    return this.prisma.transaction(async (tx) => {
      const reversalId = await this.records.recordReversal(tx, {
        userId: input.userId,
        subscriptionId: input.subscriptionId,
        gateway: input.gateway,
        type: input.type,
        amountMinor: input.amountMinor,
        currency: input.currency,
        providerAmountMinor: input.providerAmountMinor,
        providerCurrency: input.providerCurrency,
        providerTransactionId: input.providerTransactionId,
        idempotencyKey: input.idempotencyKey,
        reversesTransactionId: input.reversesTransactionId,
        invoiceId: input.invoiceId,
      });
      if (reversalId === null) {
        return false;
      }

      const replaced = await isReplacedSubscription(tx, input.userId, input.subscriptionId);
      requireRow(
        await tx.orm.public.Subscription.where({ id: input.subscriptionId }).updateFirst(
          (subscription, { fns }) => ({
            status: input.status,
            uniqueActiveKey: resolveUniqueActiveKey(input.status, input.userId),
            version: fns.add(subscription.version, 1),
          }),
        ),
        'Subscription',
      );
      if (replaced) {
        // Auth revokes by USER, so this event would take away the newer plan that was paid for.
        this.logger.warn(`reverseAndRevoke: replaced subscription=${input.subscriptionId}, kept`);
        return true;
      }
      await this.enqueueRevocation(tx, input);
      return true;
    });
  }

  private async enqueueRevocation(
    tx: PrismaSession,
    input: ReverseSubscriptionInput,
  ): Promise<void> {
    await this.outbox.enqueue(tx, {
      pattern: input.pattern,
      eventId: randomUUID(),
      aggregateType: 'Subscription',
      aggregateId: input.subscriptionId,
      payloadJson: {
        schemaVersion: BILLING_EVENT_SCHEMA_VERSION,
        producer: PAYMENT_PRODUCER,
        userId: input.userId,
        subscriptionId: input.subscriptionId,
        effectiveAt: new Date().toISOString(),
        // Revocation is immediate: entitlement ends now, not at period end.
        entitlementValidUntil: new Date().toISOString(),
        correlationId: input.correlationId,
        causationId: input.providerTransactionId ?? input.subscriptionId,
      },
    });
  }

  /**
   * Marks a subscription PAST_DUE and opens the grace window.
   *
   * Entitlement is deliberately NOT revoked here. A declined card is usually
   * temporary — an expired card, a bank hold, a travel block — and locking a
   * paying customer out the instant a renewal fails is both hostile and bad for
   * recovery. The grace sweep downgrades them if it is still unpaid when the
   * window closes.
   *
   * `gracePeriodEndsAt` is written now rather than computed later so the deadline
   * is fixed at the moment of failure and cannot drift with config changes.
   */
  async markPastDue(subscriptionId: string, userId: string, correlationId: string): Promise<void> {
    // Read now, at the moment the grace is granted: a later retune never moves a stored deadline.
    const gracePeriodEndsAt = new Date(
      Date.now() + this.settings.get(paymentSettingsRegistry.settings.billingGracePeriodMs),
    );
    this.logger.warn(
      `markPastDue: subscription=${subscriptionId} graceEndsAt=${gracePeriodEndsAt.toISOString()}`,
    );
    await this.prisma.transaction(async (tx) => {
      // Conditional: a late failure event never brings an ended or cancelled row back.
      const written = await tx.orm.public.Subscription.where({ id: subscriptionId })
        .where((subscription) =>
          subscription.status.in([SubscriptionStatus.ACTIVE, SubscriptionStatus.PAST_DUE]),
        )
        .updateAndCount((subscription, { fns }) => ({
          status: SubscriptionStatus.PAST_DUE,
          pastDueAt: new Date(),
          gracePeriodEndsAt,
          uniqueActiveKey: resolveUniqueActiveKey(SubscriptionStatus.PAST_DUE, userId),
          version: fns.add(subscription.version, 1),
        }));
      if (written === 0) {
        this.logger.warn(`markPastDue: subscription=${subscriptionId} is not running, left as is`);
        return;
      }
      await this.outbox.enqueue(tx, {
        pattern: EventPattern.BILLING_SUBSCRIPTION_PAST_DUE,
        eventId: randomUUID(),
        aggregateType: 'Subscription',
        aggregateId: subscriptionId,
        payloadJson: {
          schemaVersion: BILLING_EVENT_SCHEMA_VERSION,
          producer: PAYMENT_PRODUCER,
          userId,
          subscriptionId,
          effectiveAt: new Date().toISOString(),
          // Access continues to the end of grace, which is what auth enforces.
          entitlementValidUntil: gracePeriodEndsAt.toISOString(),
          correlationId,
          causationId: subscriptionId,
        },
      });
    });
  }

  // Revokes paid entitlement immediately without a money movement — used where
  // access must end but nothing is being refunded (grace-period expiry).
  async revokeEntitlement(params: {
    subscriptionId: string;
    userId: string;
    status: SubscriptionStatus;
    pattern: EventPattern;
    correlationId: string;
  }): Promise<void> {
    this.logger.warn(
      `revokeEntitlement: subscription=${params.subscriptionId} status=${params.status}`,
    );
    await this.prisma.transaction(async (tx) => {
      requireRow(
        await tx.orm.public.Subscription.where({ id: params.subscriptionId }).updateFirst(
          (subscription, { fns }) => ({
            status: params.status,
            uniqueActiveKey: resolveUniqueActiveKey(params.status, params.userId),
            version: fns.add(subscription.version, 1),
          }),
        ),
        'Subscription',
      );
      await this.outbox.enqueue(tx, {
        pattern: params.pattern,
        eventId: randomUUID(),
        aggregateType: 'Subscription',
        aggregateId: params.subscriptionId,
        payloadJson: {
          schemaVersion: BILLING_EVENT_SCHEMA_VERSION,
          producer: PAYMENT_PRODUCER,
          userId: params.userId,
          subscriptionId: params.subscriptionId,
          effectiveAt: new Date().toISOString(),
          // Revocation is immediate: entitlement ends now, not at period end.
          entitlementValidUntil: new Date().toISOString(),
          correlationId: params.correlationId,
          causationId: params.subscriptionId,
        },
      });
    });
  }

  async expirePastDueIfVersionMatches(
    subscriptionId: string,
    userId: string,
    expectedVersion: number,
    graceDeadline: Date,
    now: Date,
    correlationId: string,
  ): Promise<boolean> {
    this.logger.warn(`expirePastDueIfVersionMatches: subscription=${subscriptionId}`);
    return this.prisma.transaction(async (tx) => {
      const updated = await tx.orm.public.Subscription.where({
        id: subscriptionId,
        status: SubscriptionStatus.PAST_DUE,
        version: expectedVersion,
      })
        .where((subscription) =>
          and(
            subscription.gracePeriodEndsAt.eq(graceDeadline),
            subscription.gracePeriodEndsAt.lte(now),
          ),
        )
        .updateAndCount((subscription, { fns }) => ({
          status: SubscriptionStatus.EXPIRED,
          uniqueActiveKey: resolveUniqueActiveKey(SubscriptionStatus.EXPIRED, userId),
          version: fns.add(subscription.version, 1),
        }));
      if (updated === 0) {
        return false;
      }
      await this.outbox.enqueue(tx, {
        pattern: EventPattern.BILLING_SUBSCRIPTION_EXPIRED,
        eventId: randomUUID(),
        aggregateType: 'Subscription',
        aggregateId: subscriptionId,
        payloadJson: {
          schemaVersion: BILLING_EVENT_SCHEMA_VERSION,
          producer: PAYMENT_PRODUCER,
          userId,
          subscriptionId,
          effectiveAt: now.toISOString(),
          entitlementValidUntil: now.toISOString(),
          correlationId,
          causationId: subscriptionId,
        },
      });
      return true;
    });
  }

  async expireLapsedIfVersionMatches(
    subscriptionId: string,
    userId: string,
    expectedVersion: number,
    entitlementDeadline: Date,
    now: Date,
    correlationId: string,
  ): Promise<boolean> {
    this.logger.warn(`expireLapsedIfVersionMatches: subscription=${subscriptionId}`);
    return this.prisma.transaction(async (tx) => {
      const updated = await tx.orm.public.Subscription.where({
        id: subscriptionId,
        version: expectedVersion,
        uniqueActiveKey: userId,
      })
        .where((subscription) =>
          and(
            subscription.entitlementValidUntil.eq(entitlementDeadline),
            subscription.entitlementValidUntil.lte(now),
          ),
        )
        .updateAndCount((subscription, { fns }) => ({
          status: SubscriptionStatus.EXPIRED,
          uniqueActiveKey: null,
          version: fns.add(subscription.version, 1),
        }));
      if (updated === 0) {
        return false;
      }
      await this.outbox.enqueue(tx, {
        pattern: EventPattern.BILLING_SUBSCRIPTION_EXPIRED,
        eventId: randomUUID(),
        aggregateType: 'Subscription',
        aggregateId: subscriptionId,
        payloadJson: {
          schemaVersion: BILLING_EVENT_SCHEMA_VERSION,
          producer: PAYMENT_PRODUCER,
          userId,
          subscriptionId,
          effectiveAt: now.toISOString(),
          entitlementValidUntil: now.toISOString(),
          correlationId,
          causationId: subscriptionId,
        },
      });
      return true;
    });
  }
}
