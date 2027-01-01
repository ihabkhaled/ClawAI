import { Injectable, Logger } from '@nestjs/common';
import { PaymentTransactionStatus, PaymentTransactionType } from '@claw/shared-types';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type PrismaSession } from '../../../generated/prisma/client';
import { type PaymentTransaction } from '../../../generated/prisma';
import { type RecordTransactionInput } from '../types/billing-record.types';
import { type ReconciliationTransactionCandidate } from '../types/billing-reconciliation.types';
import { type RecordRefusedCaptureInput } from '../types/refused-capture.types';

/**
 * Data access for payment transactions. Append-only: a correction is a new
 * compensating row, never an edit to an existing one.
 *
 * Every write takes an explicit `tx` so a transaction row is committed in the
 * same database transaction as the state change it pays for. A charge recorded
 * outside that transaction could survive a rolled-back activation, which is a
 * customer who was billed for a subscription they do not have.
 */
@Injectable()
export class PaymentTransactionRepository {
  private readonly logger = new Logger(PaymentTransactionRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  async record(tx: PrismaSession, input: RecordTransactionInput): Promise<PaymentTransaction> {
    this.logger.debug(`record: type=${input.type} gateway=${input.gateway}`);
    return tx.orm.public.PaymentTransaction.create({
      userId: input.userId,
      subscriptionId: input.subscriptionId,
      checkoutSessionId: input.checkoutSessionId,
      gateway: input.gateway,
      type: input.type,
      status: input.status,
      amountMinor: input.amountMinor,
      currency: input.currency,
      providerAmountMinor: input.providerAmountMinor,
      providerCurrency: input.providerCurrency,
      providerTransactionId: input.providerTransactionId,
      providerOrderId: input.providerOrderId,
      idempotencyKey: input.idempotencyKey,
      priceSnapshotJson: input.priceSnapshot ?? undefined,
      fxSnapshotJson: input.fxSnapshot ?? undefined,
      capturedAt: input.capturedAt,
      refundedAt: input.refundedAt,
      reversesTransactionId: input.reversesTransactionId,
    });
  }

  /**
   * A captured payment that bought nothing. Its own key matches the one automatic compensation
   * uses, so compensation finds this row and reuses it. Writing it twice changes nothing.
   */
  async recordRefusedCapture(input: RecordRefusedCaptureInput): Promise<PaymentTransaction> {
    return this.prisma.orm.public.PaymentTransaction.upsert({
      create: {
        ...input,
        subscriptionId: null,
        type: PaymentTransactionType.CHARGE,
        status: PaymentTransactionStatus.CAPTURED,
        providerAmountMinor: input.amountMinor,
        providerCurrency: input.currency,
        idempotencyKey: `compensation-charge:${input.checkoutSessionId}:${input.providerTransactionId}`,
        capturedAt: new Date(),
      },
      update: {},
      conflictOn: ['gateway', 'providerTransactionId'],
    });
  }

  /**
   * The row for a provider transaction id, if we already recorded it.
   *
   * Checked before recording a reversal so a redelivered refund webhook finds
   * its own row and stops, rather than relying on the unique index to raise.
   */
  async findByProviderTransactionId(
    gateway: string,
    providerTransactionId: string,
  ): Promise<PaymentTransaction | null> {
    this.logger.debug(`findByProviderTransactionId: gateway=${gateway}`);
    return this.prisma.orm.public.PaymentTransaction.where({
      gateway,
      providerTransactionId,
    }).first();
  }

  /** One transaction by id. Used to read a reversed charge's frozen snapshot. */
  async findById(id: string): Promise<PaymentTransaction | null> {
    this.logger.debug(`findById: ${id}`);
    return this.prisma.orm.public.PaymentTransaction.where({ id }).first();
  }

  /**
   * The most recent successful charge on a subscription.
   *
   * A refund or chargeback names a capture, not a subscription, so this is the
   * fallback used when the reversal payload cannot be tied to a specific charge —
   * it is the row a reversal most plausibly offsets.
   */
  async findLatestChargeForSubscription(
    subscriptionId: string,
  ): Promise<PaymentTransaction | null> {
    this.logger.debug(`findLatestChargeForSubscription: subscription=${subscriptionId}`);
    return this.prisma.orm.public.PaymentTransaction.where({ subscriptionId })
      .where((transaction) =>
        transaction.type.in([PaymentTransactionType.CHARGE, PaymentTransactionType.RENEWAL]),
      )
      .orderBy((transaction) => transaction.createdAt.desc())
      .first();
  }

  /** Every transaction for a user, newest first. Powers the billing history. */
  async listForUser(userId: string, limit: number): Promise<PaymentTransaction[]> {
    this.logger.debug(`listForUser: user=${userId}`);
    return this.prisma.orm.public.PaymentTransaction.where({ userId })
      .orderBy((transaction) => transaction.createdAt.desc())
      .limit(limit)
      .all();
  }

  /** Charges with no entitlement event behind them. A reconciliation input. */
  async countByType(type: PaymentTransactionType): Promise<number> {
    return this.prisma.orm.public.PaymentTransaction.where({ type })
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  async listNonTerminalForReconciliation(
    limit: number,
  ): Promise<ReconciliationTransactionCandidate[]> {
    return this.prisma.orm.public.PaymentTransaction.where((transaction) =>
      transaction.status.in([
        PaymentTransactionStatus.PENDING,
        PaymentTransactionStatus.AUTHORIZED,
        PaymentTransactionStatus.UNRESOLVED,
      ]),
    )
      .include('checkoutSession')
      .orderBy((transaction) => transaction.createdAt.asc())
      .limit(limit)
      .all();
  }

  async countNonTerminalForReconciliation(): Promise<number> {
    return this.prisma.orm.public.PaymentTransaction.where((transaction) =>
      transaction.status.in([
        PaymentTransactionStatus.PENDING,
        PaymentTransactionStatus.AUTHORIZED,
        PaymentTransactionStatus.UNRESOLVED,
      ]),
    )
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }
}
