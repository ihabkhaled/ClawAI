import { Injectable, Logger } from '@nestjs/common';
import { EventPattern, PaymentTransactionStatus, PaymentTransactionType } from '@claw/shared-types';
import { CachedSettingsReader } from '@claw/shared-settings';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { paymentSettingsRegistry } from '../../tunable-settings/settings/payment.settings';
import { type PaymentTransaction, type Prisma, RefundStatus } from '../../../generated/prisma';
import { AutomaticAttemptOutcome } from '../enums/automatic-attempt-outcome.enum';
import {
  type AutomaticCompensationInput,
  type AutomaticRefundSource,
  type ListedCharge,
  type NewRefundResolution,
  type OpenTopupRefund,
  type PreparedAutomaticCompensation,
  type RefundableCharge,
  type RefundableChargeSummary,
  type RefundCompletionContext,
  type RefundRecord,
  type ReserveRefundInput,
} from '../types/refund.types';
import {
  AUTOMATIC_REFUND_ACTOR,
  AUTOMATIC_REFUND_EXHAUSTED_CODE,
  AUTOMATIC_REFUND_REASON,
  HAND_CALL_FAILED_CODE,
  REFUND_ANSWER_UNKNOWN_CODE,
  REFUND_IN_FLIGHT_CODE,
  REFUND_NOT_PAID_CODE,
} from '../constants/payment-compensation.constants';
import { REFUNDABLE_CHARGE_TYPES } from '../constants/refundable-charge.constants';
import { reversalEventSchema } from '../schemas/credit-wallet.schema';
import { AutomaticRefundState } from '../enums/automatic-refund-state.enum';
import { isUnanswered } from '../utilities/unanswered-refund.utility';
import {
  toAutomaticRefundState,
  toResendableAmountMinor,
} from '../utilities/automatic-refund-state.utility';
import { toRefundableChargeType } from '../utilities/refundable-charge-type.utility';

@Injectable()
export class RefundRepository {
  private readonly logger = new Logger(RefundRepository.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: CachedSettingsReader,
  ) {}

  async findByIdempotencyKey(
    requestedByUserId: string,
    idempotencyKey: string,
  ): Promise<RefundRecord | null> {
    return this.prisma.refund.findUnique({
      where: {
        requestedByUserId_idempotencyKey: { requestedByUserId, idempotencyKey },
      },
    });
  }

  // Every decision about which row a gateway answer or event belongs to is taken while holding the
  // charge's row lock, the same lock the balance trigger takes.
  async lockCharge(tx: Prisma.TransactionClient, chargeId: string): Promise<void> {
    await tx.$queryRaw`SELECT "id" FROM "payment_transactions" WHERE "id" = ${chargeId} FOR UPDATE`;
  }

  async lockChargeOfRefund(tx: Prisma.TransactionClient, refundId: string): Promise<void> {
    await tx.$queryRaw`SELECT p."id" FROM "payment_transactions" p
      JOIN "refunds" r ON r."payment_transaction_id" = p."id"
      WHERE r."id" = ${refundId} FOR UPDATE OF p`;
  }

  async findById(tx: Prisma.TransactionClient, id: string): Promise<RefundRecord> {
    return tx.refund.findUniqueOrThrow({ where: { id } });
  }

  async findByProviderRefundId(
    gateway: string,
    providerRefundId: string,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<RefundRecord | null> {
    return db.refund.findUnique({
      where: { gateway_providerRefundId: { gateway, providerRefundId } },
    });
  }

  /**
   * A captured charge that may still be reversed.
   *
   * `subscriptionId` is NOT required non-null any more: a PAYG credit top-up is
   * a real captured charge that buys a balance rather than a plan, and refusing
   * to find it here would leave a refunded top-up with the money returned and
   * the credit still in the wallet.
   *
   * `providerTransactionId` is still required — a charge we cannot name at the
   * gateway cannot be refunded at the gateway either.
   */
  async findCapturedCharge(
    id: string,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<RefundableCharge | null> {
    const charge = await db.paymentTransaction.findFirst({
      where: {
        id,
        type: { in: [...REFUNDABLE_CHARGE_TYPES] },
        status: PaymentTransactionStatus.CAPTURED,
        providerTransactionId: { not: null },
      },
    });
    const providerTransactionId = charge?.providerTransactionId ?? null;
    if (charge === null || providerTransactionId === null) {
      return null;
    }
    const type = toRefundableChargeType(charge.type);
    if (type === null) {
      return null;
    }
    return {
      id: charge.id,
      userId: charge.userId,
      subscriptionId: charge.subscriptionId,
      type,
      gateway: charge.gateway,
      amountMinor: charge.amountMinor,
      currency: charge.currency,
      providerAmountMinor: charge.providerAmountMinor ?? charge.amountMinor,
      providerCurrency: charge.providerCurrency ?? charge.currency,
      providerTransactionId,
    };
  }

  async listRefundableCharges(): Promise<RefundableChargeSummary[]> {
    // Charges with an unfinished automatic refund come on their own query: they must stay visible
    // however many newer payments there are.
    const [recent, unfinished] = await Promise.all([
      this.findListedCharges({}),
      this.findListedCharges({
        AND: [
          {
            OR: [
              {
                refunds: {
                  some: {
                    automatic: true,
                    status: { in: [RefundStatus.PENDING, RefundStatus.FAILED] },
                  },
                  none: { status: RefundStatus.SUCCEEDED },
                },
              },
              {
                refunds: {
                  some: {
                    status: RefundStatus.PENDING,
                    failureCode: { in: [REFUND_ANSWER_UNKNOWN_CODE, REFUND_IN_FLIGHT_CODE] },
                  },
                },
              },
            ],
          },
        ],
      }),
    ]);
    const rows = new Map([...unfinished, ...recent].map((row) => [row.id, row]));
    const staleBefore = this.staleCallBefore();
    return [...rows.values()].flatMap((row) => {
      // Without a subscription only a refused capture belongs here, and it carries a failure code.
      const automaticRefund = toAutomaticRefundState(row.refunds, staleBefore);
      const isUnexplained = row.subscriptionId === null && !row.failureCode;
      if ((isUnexplained && automaticRefund !== AutomaticRefundState.UNKNOWN) || !row.capturedAt) {
        return [];
      }
      return [
        {
          id: row.id,
          userId: row.userId,
          // Empty for a refused capture: the view carries a string, and the screen does not show it.
          subscriptionId: row.subscriptionId ?? '',
          gateway: row.gateway,
          amountMinor: row.amountMinor,
          currency: row.currency,
          providerAmountMinor: row.providerAmountMinor ?? row.amountMinor,
          providerCurrency: row.providerCurrency ?? row.currency,
          capturedAt: row.capturedAt,
          reservedAmounts: row.refunds
            .filter((refund) => refund.status !== RefundStatus.FAILED)
            .map((refund) => refund.amountMinor),
          automaticRefund,
          unansweredAmountMinor: toResendableAmountMinor(row.gateway, row.refunds, staleBefore),
          unansweredRefundId: row.refunds.find((r) => isUnanswered(r, staleBefore))?.id ?? null,
        },
      ];
    });
  }

  private async findListedCharges(
    extra: Prisma.PaymentTransactionWhereInput,
  ): Promise<ListedCharge[]> {
    return this.prisma.paymentTransaction.findMany({
      where: {
        // A captured payment that bought nothing has no subscription and a failure code. It is
        // listed too: it is the one an operator must be able to find and return.
        OR: [
          {
            type: {
              in: [
                PaymentTransactionType.CHARGE,
                PaymentTransactionType.RENEWAL,
                PaymentTransactionType.PRORATION_CHARGE,
              ],
            },
            subscriptionId: { not: null },
          },
          {
            type: PaymentTransactionType.CHARGE,
            subscriptionId: null,
            failureCode: { not: null },
          },
          // A top-up is listed only while a refund of it has no answer, so it can be closed.
          {
            type: PaymentTransactionType.CREDIT_TOPUP,
            refunds: {
              some: {
                status: RefundStatus.PENDING,
                providerRefundId: null,
                failureCode: { in: [REFUND_ANSWER_UNKNOWN_CODE, REFUND_IN_FLIGHT_CODE] },
              },
            },
          },
        ],
        status: PaymentTransactionStatus.CAPTURED,
        capturedAt: { not: null },
        ...extra,
      },
      orderBy: { capturedAt: 'desc' },
      take: 50,
      select: {
        id: true,
        userId: true,
        subscriptionId: true,
        gateway: true,
        amountMinor: true,
        currency: true,
        providerAmountMinor: true,
        providerCurrency: true,
        capturedAt: true,
        failureCode: true,
        refunds: {
          select: {
            id: true,
            amountMinor: true,
            status: true,
            automatic: true,
            failureCode: true,
            providerRefundId: true,
            updatedAt: true,
            createdAt: true,
          },
        },
      },
    });
  }

  // Our own refund of exactly this amount that the gateway has not answered for yet, automatic or
  // by hand. A gateway event that arrives now is about it.
  async findUnaccepted(
    paymentTransactionId: string,
    amountMinor: number,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<RefundRecord | null> {
    return db.refund.findFirst({
      where: {
        paymentTransactionId,
        amountMinor,
        status: RefundStatus.PENDING,
        providerRefundId: null,
      },
    });
  }

  async listReservedAmounts(
    paymentTransactionId: string,
    db: Prisma.TransactionClient = this.prisma,
    excludingRefundId?: string,
  ): Promise<number[]> {
    const rows = await db.refund.findMany({
      where: {
        paymentTransactionId,
        ...(excludingRefundId === undefined ? {} : { id: { not: excludingRefundId } }),
        status: { in: [RefundStatus.PENDING, RefundStatus.SUCCEEDED] },
      },
      select: { amountMinor: true },
    });
    return rows.map((row) => row.amountMinor);
  }

  async listReservedProviderAmounts(paymentTransactionId: string): Promise<number[]> {
    const rows = await this.prisma.refund.findMany({
      where: {
        paymentTransactionId,
        status: { in: [RefundStatus.PENDING, RefundStatus.SUCCEEDED] },
      },
      select: { providerAmountMinor: true },
    });
    return rows.map((row) => row.providerAmountMinor);
  }

  async reserve(
    input: ReserveRefundInput,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<RefundRecord> {
    this.logger.log(`reserve: transaction=${input.paymentTransactionId}`);
    return db.refund.create({
      data: {
        paymentTransactionId: input.paymentTransactionId,
        subscriptionId: input.charge.subscriptionId,
        invoiceId: null,
        userId: input.charge.userId,
        requestedByUserId: input.requestedByUserId,
        gateway: input.charge.gateway,
        status: RefundStatus.PENDING,
        amountMinor: input.amountMinor,
        currency: input.charge.currency,
        providerAmountMinor: input.providerAmountMinor,
        providerCurrency: input.providerCurrency,
        idempotencyKey: input.idempotencyKey,
        providerIdempotencyKey: input.providerIdempotencyKey,
        reason: input.reason,
        ...(input.failureCode === undefined ? {} : { failureCode: input.failureCode }),
      },
    });
  }

  /** Reserves and marks the call open, unless this charge already has one open: then null. */
  async reserveForCall(
    input: ReserveRefundInput,
    db?: Prisma.TransactionClient,
  ): Promise<RefundRecord | null> {
    const work = async (tx: Prisma.TransactionClient): Promise<RefundRecord | null> => {
      await this.lockCharge(tx, input.paymentTransactionId);
      const open = await this.findOpenCall(input.paymentTransactionId, tx);
      return open === null
        ? this.reserve({ ...input, failureCode: REFUND_IN_FLIGHT_CODE }, tx)
        : null;
    };
    return db === undefined ? this.prisma.$transaction(work) : work(db);
  }

  // Before an automatic Paymob call: one caller wins, and a crash leaves the mark behind.
  async claimAutomaticCall(id: string): Promise<boolean> {
    const work = async (tx: Prisma.TransactionClient): Promise<boolean> => {
      await this.lockChargeOfRefund(tx, id);
      const written = await tx.refund.updateMany({
        where: {
          id,
          status: RefundStatus.PENDING,
          providerRefundId: null,
          OR: [
            { failureCode: null },
            { failureCode: { notIn: [REFUND_ANSWER_UNKNOWN_CODE, REFUND_IN_FLIGHT_CODE] } },
          ],
        },
        data: { failureCode: REFUND_IN_FLIGHT_CODE, nextAttemptAt: null },
      });
      return written.count === 1;
    };
    return this.prisma.$transaction(work);
  }

  // Before asking PayPal again: only an unanswered row, and only one asker.
  async claimResend(id: string, db?: Prisma.TransactionClient): Promise<boolean> {
    const work = async (tx: Prisma.TransactionClient): Promise<boolean> => {
      await this.lockChargeOfRefund(tx, id);
      const written = await tx.refund.updateMany({
        where: {
          id,
          status: RefundStatus.PENDING,
          providerRefundId: null,
          OR: [
            { failureCode: REFUND_ANSWER_UNKNOWN_CODE },
            { failureCode: REFUND_IN_FLIGHT_CODE, updatedAt: { lte: this.staleCallBefore() } },
          ],
        },
        data: { failureCode: REFUND_IN_FLIGHT_CODE },
      });
      return written.count === 1;
    };
    return db === undefined ? this.prisma.$transaction(work) : work(db);
  }

  async findForResolution(id: string, tx: Prisma.TransactionClient): Promise<RefundRecord | null> {
    // The row is locked too: nothing changes it between this read and the record.
    await tx.$queryRaw`SELECT "id" FROM "refunds" WHERE "id" = ${id} FOR UPDATE`;
    return tx.refund.findUnique({ where: { id } });
  }

  async findWithCharge(
    id: string,
  ): Promise<(RefundRecord & { paymentTransaction: PaymentTransaction }) | null> {
    return this.prisma.refund.findUnique({ where: { id }, include: { paymentTransaction: true } });
  }

  // Frees the reserved amount. Nothing is reopened or resent by this.
  async markConfirmedNotRefunded(id: string, tx: Prisma.TransactionClient): Promise<void> {
    await tx.refund.update({
      where: { id },
      data: { status: RefundStatus.FAILED, failureCode: REFUND_NOT_PAID_CODE, nextAttemptAt: null },
    });
  }

  async createResolution(data: NewRefundResolution, tx: Prisma.TransactionClient): Promise<void> {
    await tx.refundResolution.create({ data });
  }

  /** A call older than this cannot still be running. */
  staleCallBefore(): Date {
    const settleMs = this.settings.get(paymentSettingsRegistry.settings.refundCallSettleMs);
    return new Date(Date.now() - settleMs);
  }

  // A finished refund is left as it is. One marked FAILED meanwhile is open again, because the
  // gateway has accepted it.
  async markProviderAccepted(
    tx: Prisma.TransactionClient,
    id: string,
    providerRefundId: string,
  ): Promise<RefundRecord> {
    await tx.refund.updateMany({
      where: { id, status: { not: RefundStatus.SUCCEEDED } },
      data: {
        status: RefundStatus.PENDING,
        providerRefundId,
        failureCode: null,
        nextAttemptAt: null,
        attempts: { increment: 1 },
      },
    });
    return this.findById(tx, id);
  }

  // An event closed `holder` with the gateway id that `own`'s call has just returned: two equal
  // refunds, crossed. The result moves to the call it belongs to, and `holder` is what it was before:
  // still waiting, or failed when its call already failed. The money rows do not change.
  async moveAnswer(
    tx: Prisma.TransactionClient,
    holder: RefundRecord,
    own: RefundRecord,
  ): Promise<RefundRecord> {
    const holderFailed = holder.failureCode === HAND_CALL_FAILED_CODE;
    await tx.refund.update({
      where: { id: holder.id },
      data: {
        status: holderFailed ? RefundStatus.FAILED : RefundStatus.PENDING,
        providerRefundId: null,
        completedAt: null,
      },
    });
    return tx.refund.update({
      where: { id: own.id },
      data: {
        status: holder.status,
        providerRefundId: holder.providerRefundId,
        completedAt: holder.completedAt,
        failureCode: null,
      },
    });
  }

  async lockUserCredit(tx: Prisma.TransactionClient, userId: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 0))`;
  }

  async findPriceSnapshot(chargeId: string, db: Prisma.TransactionClient): Promise<unknown> {
    const charge = await db.paymentTransaction.findUniqueOrThrow({
      where: { id: chargeId },
      select: { priceSnapshotJson: true },
    });
    return charge.priceSnapshotJson;
  }

  // Automatic refunds return credit that was never given, so only hand refunds are counted.
  async listOpenTopupRefunds(
    userId: string,
    db: Prisma.TransactionClient,
    excludingRefundId?: string,
  ): Promise<OpenTopupRefund[]> {
    const rows = await db.refund.findMany({
      where: {
        userId,
        ...(excludingRefundId === undefined ? {} : { id: { not: excludingRefundId } }),
        automatic: false,
        status: RefundStatus.PENDING,
        paymentTransaction: { type: PaymentTransactionType.CREDIT_TOPUP },
      },
      select: {
        amountMinor: true,
        paymentTransaction: { select: { amountMinor: true, priceSnapshotJson: true } },
      },
    });
    return rows.map((row) => ({
      amountMinor: row.amountMinor,
      chargedMinor: row.paymentTransaction.amountMinor,
      priceSnapshot: row.paymentTransaction.priceSnapshotJson,
    }));
  }

  async listUnsettledReversalCredits(
    userId: string,
    publishedSince: Date,
    db: Prisma.TransactionClient,
  ): Promise<string[]> {
    const events = await db.outboxEvent.findMany({
      where: {
        pattern: EventPattern.BILLING_CREDIT_TOPUP_REVERSED,
        payloadJson: { path: ['userId'], equals: userId },
        OR: [{ publishedAt: null }, { publishedAt: { gte: publishedSince } }],
      },
      select: { payloadJson: true },
    });
    return events.map((event) => reversalEventSchema.parse(event.payloadJson).creditMicroUsd);
  }

  async prepareAutomaticCompensation(
    input: AutomaticCompensationInput,
  ): Promise<PreparedAutomaticCompensation | null> {
    return this.prisma.$transaction(async (tx) => {
      const existingCharge = await tx.paymentTransaction.findUnique({
        where: {
          gateway_providerTransactionId: {
            gateway: input.gateway,
            providerTransactionId: input.providerTransactionId,
          },
        },
      });
      // Never refund by itself a payment that bought a plan or credit.
      if (
        existingCharge !== null &&
        (existingCharge.subscriptionId !== null ||
          existingCharge.type === PaymentTransactionType.CREDIT_TOPUP)
      ) {
        return null;
      }
      const charge =
        existingCharge ??
        (await tx.paymentTransaction.create({
          data: {
            userId: input.userId,
            subscriptionId: null,
            checkoutSessionId: input.checkoutSessionId,
            gateway: input.gateway,
            type: PaymentTransactionType.CHARGE,
            status: PaymentTransactionStatus.CAPTURED,
            amountMinor: input.amountMinor,
            currency: input.currency,
            providerAmountMinor: input.amountMinor,
            providerCurrency: input.currency,
            providerTransactionId: input.providerTransactionId,
            providerOrderId: input.providerOrderId,
            idempotencyKey: `compensation-charge:${input.checkoutSessionId}:${input.providerTransactionId}`,
            failureCode: input.failureCode,
            capturedAt: new Date(),
          },
        }));

      // By charge, not by checkout: one checkout can take several payments.
      const existingRefund = await tx.refund.findFirst({
        where: { paymentTransactionId: charge.id, automatic: true },
      });
      // A refund already open on this charge reserves the money; a second one would be rejected
      // by the database on every delivery, for ever.
      const otherRefund =
        existingRefund ??
        (await tx.refund.findFirst({
          where: {
            paymentTransactionId: charge.id,
            status: { in: [RefundStatus.PENDING, RefundStatus.SUCCEEDED] },
          },
        }));
      const refund =
        otherRefund ??
        (await this.createAutomaticRefund(tx, charge, {
          checkoutSessionId: input.checkoutSessionId,
          reason: input.reason,
          failureCode: input.failureCode,
        }));
      return {
        refund,
        providerTransactionId: input.providerTransactionId,
        checkoutSessionId: input.checkoutSessionId,
      };
    });
  }

  // A hand refund of a refused capture holds the money while it runs, so compensation arriving then
  // opens nothing. When that hand refund fails, the automatic one is opened here for the sweep.
  async restoreAutomaticRefund(paymentTransactionId: string): Promise<void> {
    try {
      await this.prisma.$transaction(async (tx) => {
        const charge = await tx.paymentTransaction.findFirst({
          where: {
            id: paymentTransactionId,
            type: PaymentTransactionType.CHARGE,
            status: PaymentTransactionStatus.CAPTURED,
            subscriptionId: null,
            failureCode: { not: null },
            checkoutSessionId: { not: null },
          },
        });
        const checkoutSessionId = charge?.checkoutSessionId ?? null;
        if (charge === null || checkoutSessionId === null) {
          return;
        }
        const open = await tx.refund.findFirst({
          where: {
            paymentTransactionId,
            OR: [
              { automatic: true },
              { status: { in: [RefundStatus.PENDING, RefundStatus.SUCCEEDED] } },
            ],
          },
        });
        if (open === null) {
          await this.createAutomaticRefund(tx, charge, {
            checkoutSessionId,
            reason: AUTOMATIC_REFUND_REASON,
            failureCode: charge.failureCode,
          });
        }
      });
    } catch {
      // Compensation opened it at the same moment, or the database is down: the next delivery or
      // reconciliation run calls compensation again.
      this.logger.error(`restoreAutomaticRefund: not opened transaction=${paymentTransactionId}`);
    }
  }

  private async createAutomaticRefund(
    tx: Prisma.TransactionClient,
    charge: PaymentTransaction,
    source: AutomaticRefundSource,
  ): Promise<RefundRecord> {
    // The first return of a checkout keeps the short gateway key; a further payment adds its charge.
    const first = await tx.refund.findUnique({
      where: {
        requestedByUserId_idempotencyKey: {
          requestedByUserId: AUTOMATIC_REFUND_ACTOR,
          idempotencyKey: `automatic:${source.checkoutSessionId}`,
        },
      },
    });
    const suffix = first === null ? '' : `:${charge.id}`;
    return tx.refund.create({
      data: {
        paymentTransactionId: charge.id,
        subscriptionId: charge.subscriptionId,
        invoiceId: null,
        userId: charge.userId,
        requestedByUserId: AUTOMATIC_REFUND_ACTOR,
        gateway: charge.gateway,
        status: RefundStatus.PENDING,
        amountMinor: charge.amountMinor,
        currency: charge.currency,
        providerAmountMinor: charge.providerAmountMinor ?? charge.amountMinor,
        providerCurrency: charge.providerCurrency ?? charge.currency,
        idempotencyKey: `automatic:${source.checkoutSessionId}${suffix}`,
        providerIdempotencyKey: `auto-refund:${source.checkoutSessionId}${suffix}`,
        reason: source.reason,
        failureCode: source.failureCode,
        automatic: true,
        nextAttemptAt: new Date(),
      },
    });
  }

  async listRetryableAutomaticCompensations(
    now: Date,
    limit: number,
  ): Promise<PreparedAutomaticCompensation[]> {
    const rows = await this.prisma.refund.findMany({
      where: {
        automatic: true,
        status: RefundStatus.PENDING,
        providerRefundId: null,
        nextAttemptAt: { lte: now },
      },
      include: { paymentTransaction: true },
      orderBy: { nextAttemptAt: 'asc' },
      take: limit,
    });
    return rows.flatMap((row) => {
      const providerTransactionId = row.paymentTransaction.providerTransactionId;
      const checkoutSessionId = row.paymentTransaction.checkoutSessionId;
      return providerTransactionId === null || checkoutSessionId === null
        ? []
        : [{ refund: row, providerTransactionId, checkoutSessionId }];
    });
  }

  // EXHAUSTED was the last attempt: the refund is then FAILED, which frees the reserved amount so a
  // person can refund it from the admin list. A refund the gateway already answered for is not touched.
  async markAutomaticAttemptFailed(
    id: string,
    failureCode: string,
  ): Promise<AutomaticAttemptOutcome> {
    const refund = await this.prisma.refund.findUnique({ where: { id } });
    const attempts = (refund?.attempts ?? 0) + 1;
    // Read outside any transaction: the values are settled first, then the row is written once.
    const limit = this.settings.get(paymentSettingsRegistry.settings.automaticRefundMaxAttempts);
    const baseMs = this.settings.get(paymentSettingsRegistry.settings.automaticRefundRetryBaseMs);
    const exhausted = attempts >= limit;
    const delayMs = baseMs * 2 ** Math.min(attempts - 1, 6);
    const written = await this.prisma.$transaction(async (tx) => {
      await this.lockChargeOfRefund(tx, id);
      return tx.refund.updateMany({
        where: { id, status: RefundStatus.PENDING, providerRefundId: null },
        data: {
          status: exhausted ? RefundStatus.FAILED : RefundStatus.PENDING,
          failureCode: exhausted ? AUTOMATIC_REFUND_EXHAUSTED_CODE : failureCode,
          attempts: { increment: 1 },
          nextAttemptAt: exhausted ? null : new Date(Date.now() + delayMs),
        },
      });
    });
    if (written.count === 0) {
      return AutomaticAttemptOutcome.SETTLED;
    }
    return exhausted ? AutomaticAttemptOutcome.EXHAUSTED : AutomaticAttemptOutcome.DEFERRED;
  }

  /** The refund of this charge whose gateway call has no answer yet, or never got one. */
  async findOpenCall(
    chargeId: string,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<RefundRecord | null> {
    return db.refund.findFirst({
      where: {
        paymentTransactionId: chargeId,
        status: RefundStatus.PENDING,
        providerRefundId: null,
        failureCode: { in: [REFUND_ANSWER_UNKNOWN_CODE, REFUND_IN_FLIGHT_CODE] },
      },
    });
  }

  // Kept PENDING, so the money stays reserved and no sweep resends it. False when a gateway event
  // finished the row while our call was open.
  async markAnswerUnknown(id: string): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      await this.lockChargeOfRefund(tx, id);
      const written = await tx.refund.updateMany({
        where: { id, status: RefundStatus.PENDING, providerRefundId: null },
        data: {
          failureCode: REFUND_ANSWER_UNKNOWN_CODE,
          nextAttemptAt: null,
          attempts: { increment: 1 },
        },
      });
      if (written.count === 0) {
        await tx.refund.updateMany({
          where: { id, status: RefundStatus.SUCCEEDED },
          data: { failureCode: REFUND_ANSWER_UNKNOWN_CODE },
        });
      }
      return written.count > 0;
    });
  }

  // False when a gateway event finished the row while our call was failing. The failure is kept on
  // it, so a later answer for another equal refund knows this call is over.
  async markFailed(id: string, failureCode: string): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      await this.lockChargeOfRefund(tx, id);
      const written = await tx.refund.updateMany({
        where: { id, status: RefundStatus.PENDING, providerRefundId: null },
        data: { status: RefundStatus.FAILED, failureCode },
      });
      if (written.count === 0) {
        await tx.refund.updateMany({
          where: { id, status: RefundStatus.SUCCEEDED },
          data: { failureCode: HAND_CALL_FAILED_CODE },
        });
      }
      return written.count > 0;
    });
  }

  async findForCompletion(
    tx: Prisma.TransactionClient,
    id: string,
  ): Promise<RefundCompletionContext | null> {
    const row = await tx.refund.findUnique({
      where: { id },
      include: { paymentTransaction: true, subscription: true },
    });
    if (row === null) {
      return null;
    }
    const { paymentTransaction, subscription, ...refund } = row;
    return { refund, charge: paymentTransaction, subscription };
  }

  async markSucceeded(
    tx: Prisma.TransactionClient,
    id: string,
    providerRefundId: string,
    completedAt: Date,
  ): Promise<RefundRecord> {
    return tx.refund.update({
      where: { id },
      data: {
        status: RefundStatus.SUCCEEDED,
        providerRefundId,
        failureCode: null,
        completedAt,
      },
    });
  }

  async sumSucceededAmount(
    tx: Prisma.TransactionClient,
    paymentTransactionId: string,
  ): Promise<number> {
    const aggregate = await tx.refund.aggregate({
      where: { paymentTransactionId, status: RefundStatus.SUCCEEDED },
      _sum: { amountMinor: true },
    });
    return aggregate._sum.amountMinor ?? 0;
  }
}
