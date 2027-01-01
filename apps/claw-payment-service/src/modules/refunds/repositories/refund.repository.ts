import { and, or } from '@prisma/orm-postgres/orm-client';
import { requireRow, withRelation } from '@claw/shared-utilities';
import { Injectable, Logger } from '@nestjs/common';
import { EventPattern, PaymentTransactionStatus, PaymentTransactionType } from '@claw/shared-types';
import { CachedSettingsReader } from '@claw/shared-settings';

import { outboxEventsOfUser } from '../../outbox/utilities/outbox-events-of-user.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { paymentSettingsRegistry } from '../../tunable-settings/settings/payment.settings';
import { type PrismaSession } from '../../../generated/prisma/client';
import { type PaymentTransaction, RefundStatus } from '../../../generated/prisma';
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
    return this.prisma.orm.public.Refund.where({ requestedByUserId, idempotencyKey }).first();
  }

  // Every decision about which row a gateway answer or event belongs to is taken while holding the
  // charge's row lock, the same lock the balance trigger takes.
  async lockCharge(tx: PrismaSession, chargeId: string): Promise<void> {
    await tx.query(
      tx.raw.sql`SELECT "id" FROM "payment_transactions" WHERE "id" = ${chargeId} FOR UPDATE`
        .returnsRow({ id: 'pg/text@1' })
        .build(),
    );
  }

  async lockChargeOfRefund(tx: PrismaSession, refundId: string): Promise<void> {
    await tx.query(
      tx.raw.sql`SELECT p."id" FROM "payment_transactions" p
        JOIN "refunds" r ON r."payment_transaction_id" = p."id"
        WHERE r."id" = ${refundId} FOR UPDATE OF p`
        .returnsRow({ id: 'pg/text@1' })
        .build(),
    );
  }

  async findById(tx: PrismaSession, id: string): Promise<RefundRecord> {
    return tx.orm.public.Refund.where({ id })
      .first()
      .then((row) => requireRow(row, 'Refund'));
  }

  async findByProviderRefundId(
    gateway: string,
    providerRefundId: string,
    db: PrismaSession = this.prisma,
  ): Promise<RefundRecord | null> {
    return db.orm.public.Refund.where({ gateway, providerRefundId }).first();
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
    db: PrismaSession = this.prisma,
  ): Promise<RefundableCharge | null> {
    const charge = await db.orm.public.PaymentTransaction.where({
      id,
      status: PaymentTransactionStatus.CAPTURED,
    })
      .where((transaction) =>
        and(
          transaction.type.in([...REFUNDABLE_CHARGE_TYPES]),
          transaction.providerTransactionId.isNotNull(),
        ),
      )
      .first();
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
      this.findListedCharges(false),
      this.findListedCharges(true),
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

  // A captured payment that bought nothing has no subscription and a failure code. It is listed
  // too: it is the one an operator must be able to find and return.
  private async findListedCharges(unfinishedOnly: boolean): Promise<ListedCharge[]> {
    return this.prisma.orm.public.PaymentTransaction.where({
      status: PaymentTransactionStatus.CAPTURED,
    })
      .where((charge) =>
        and(
          charge.capturedAt.isNotNull(),
          or(
            and(
              charge.type.in([
                PaymentTransactionType.CHARGE,
                PaymentTransactionType.RENEWAL,
                PaymentTransactionType.PRORATION_CHARGE,
              ]),
              charge.subscriptionId.isNotNull(),
            ),
            and(
              charge.type.eq(PaymentTransactionType.CHARGE),
              charge.subscriptionId.isNull(),
              charge.failureCode.isNotNull(),
            ),
            // A top-up is listed only while a refund of it has no answer, so it can be closed.
            and(
              charge.type.eq(PaymentTransactionType.CREDIT_TOPUP),
              charge.refunds.some((refund) =>
                and(
                  refund.status.eq(RefundStatus.PENDING),
                  refund.providerRefundId.isNull(),
                  refund.failureCode.in([REFUND_ANSWER_UNKNOWN_CODE, REFUND_IN_FLIGHT_CODE]),
                ),
              ),
            ),
          ),
        ),
      )
      .with((query) =>
        unfinishedOnly
          ? query.where((charge) =>
              or(
                and(
                  charge.refunds.some((refund) =>
                    and(
                      refund.automatic.eq(true),
                      refund.status.in([RefundStatus.PENDING, RefundStatus.FAILED]),
                    ),
                  ),
                  charge.refunds.none({ status: RefundStatus.SUCCEEDED }),
                ),
                charge.refunds.some((refund) =>
                  and(
                    refund.status.eq(RefundStatus.PENDING),
                    refund.failureCode.in([REFUND_ANSWER_UNKNOWN_CODE, REFUND_IN_FLIGHT_CODE]),
                  ),
                ),
              ),
            )
          : query,
      )
      .select(
        'id',
        'userId',
        'subscriptionId',
        'gateway',
        'amountMinor',
        'currency',
        'providerAmountMinor',
        'providerCurrency',
        'capturedAt',
        'failureCode',
      )
      .include('refunds', (refunds) =>
        refunds.select(
          'id',
          'amountMinor',
          'status',
          'automatic',
          'failureCode',
          'providerRefundId',
          'updatedAt',
          'createdAt',
        ),
      )
      .orderBy((charge) => charge.capturedAt.desc())
      .limit(50)
      .all();
  }

  // Our own refund of exactly this amount that the gateway has not answered for yet, automatic or
  // by hand. A gateway event that arrives now is about it.
  async findUnaccepted(
    paymentTransactionId: string,
    amountMinor: number,
    db: PrismaSession = this.prisma,
  ): Promise<RefundRecord | null> {
    return db.orm.public.Refund.where({
      paymentTransactionId,
      amountMinor,
      status: RefundStatus.PENDING,
      providerRefundId: null,
    }).first();
  }

  async listReservedAmounts(
    paymentTransactionId: string,
    db: PrismaSession = this.prisma,
    excludingRefundId?: string,
  ): Promise<number[]> {
    const rows = await db.orm.public.Refund.where({ paymentTransactionId })
      .where((refund) => refund.status.in([RefundStatus.PENDING, RefundStatus.SUCCEEDED]))
      .with((query) =>
        excludingRefundId === undefined
          ? query
          : query.where((refund) => refund.id.neq(excludingRefundId)),
      )
      .select('amountMinor')
      .all();
    return rows.map((row) => row.amountMinor);
  }

  async listReservedProviderAmounts(paymentTransactionId: string): Promise<number[]> {
    const rows = await this.prisma.orm.public.Refund.where({ paymentTransactionId })
      .where((refund) => refund.status.in([RefundStatus.PENDING, RefundStatus.SUCCEEDED]))
      .select('providerAmountMinor')
      .all();
    return rows.map((row) => row.providerAmountMinor);
  }

  async reserve(input: ReserveRefundInput, db: PrismaSession = this.prisma): Promise<RefundRecord> {
    this.logger.log(`reserve: transaction=${input.paymentTransactionId}`);
    return db.orm.public.Refund.create({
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
    });
  }

  /** Reserves and marks the call open, unless this charge already has one open: then null. */
  async reserveForCall(
    input: ReserveRefundInput,
    db?: PrismaSession,
  ): Promise<RefundRecord | null> {
    const work = async (tx: PrismaSession): Promise<RefundRecord | null> => {
      await this.lockCharge(tx, input.paymentTransactionId);
      const open = await this.findOpenCall(input.paymentTransactionId, tx);
      return open === null
        ? this.reserve({ ...input, failureCode: REFUND_IN_FLIGHT_CODE }, tx)
        : null;
    };
    return db === undefined ? this.prisma.transaction(work) : work(db);
  }

  // Before an automatic Paymob call: one caller wins, and a crash leaves the mark behind.
  async claimAutomaticCall(id: string): Promise<boolean> {
    const work = async (tx: PrismaSession): Promise<boolean> => {
      await this.lockChargeOfRefund(tx, id);
      const written = await tx.orm.public.Refund.where({
        id,
        status: RefundStatus.PENDING,
        providerRefundId: null,
      })
        .where((refund) =>
          or(
            refund.failureCode.isNull(),
            refund.failureCode.notIn([REFUND_ANSWER_UNKNOWN_CODE, REFUND_IN_FLIGHT_CODE]),
          ),
        )
        .updateAndCount({ failureCode: REFUND_IN_FLIGHT_CODE, nextAttemptAt: null });
      return written === 1;
    };
    return this.prisma.transaction(work);
  }

  // Before asking PayPal again: only an unanswered row, and only one asker.
  async claimResend(id: string, db?: PrismaSession): Promise<boolean> {
    const work = async (tx: PrismaSession): Promise<boolean> => {
      await this.lockChargeOfRefund(tx, id);
      const written = await tx.orm.public.Refund.where({
        id,
        status: RefundStatus.PENDING,
        providerRefundId: null,
      })
        .where((refund) =>
          or(
            refund.failureCode.eq(REFUND_ANSWER_UNKNOWN_CODE),
            and(
              refund.failureCode.eq(REFUND_IN_FLIGHT_CODE),
              refund.updatedAt.lte(this.staleCallBefore()),
            ),
          ),
        )
        .updateAndCount({ failureCode: REFUND_IN_FLIGHT_CODE });
      return written === 1;
    };
    return db === undefined ? this.prisma.transaction(work) : work(db);
  }

  async findForResolution(id: string, tx: PrismaSession): Promise<RefundRecord | null> {
    // The row is locked too: nothing changes it between this read and the record.
    await tx.query(
      tx.raw.sql`SELECT "id" FROM "refunds" WHERE "id" = ${id} FOR UPDATE`
        .returnsRow({ id: 'pg/text@1' })
        .build(),
    );
    return tx.orm.public.Refund.where({ id }).first();
  }

  async findWithCharge(
    id: string,
  ): Promise<(RefundRecord & { paymentTransaction: PaymentTransaction }) | null> {
    return this.prisma.orm.public.Refund.where({ id }).include('paymentTransaction').first();
  }

  // Frees the reserved amount. Nothing is reopened or resent by this.
  async markConfirmedNotRefunded(id: string, tx: PrismaSession): Promise<void> {
    requireRow(
      await tx.orm.public.Refund.where({ id }).updateFirst({
        status: RefundStatus.FAILED,
        failureCode: REFUND_NOT_PAID_CODE,
        nextAttemptAt: null,
      }),
      'Refund',
    );
  }

  async createResolution(data: NewRefundResolution, tx: PrismaSession): Promise<void> {
    await tx.orm.public.RefundResolution.create(data);
  }

  /** A call older than this cannot still be running. */
  staleCallBefore(): Date {
    const settleMs = this.settings.get(paymentSettingsRegistry.settings.refundCallSettleMs);
    return new Date(Date.now() - settleMs);
  }

  // A finished refund is left as it is. One marked FAILED meanwhile is open again, because the
  // gateway has accepted it.
  async markProviderAccepted(
    tx: PrismaSession,
    id: string,
    providerRefundId: string,
  ): Promise<RefundRecord> {
    await tx.orm.public.Refund.where({ id })
      .where((refund) => refund.status.neq(RefundStatus.SUCCEEDED))
      .updateAndCount((row, { fns }) => ({
        status: RefundStatus.PENDING,
        providerRefundId,
        failureCode: null,
        nextAttemptAt: null,
        attempts: fns.add(row.attempts, 1),
      }));
    return this.findById(tx, id);
  }

  // An event closed `holder` with the gateway id that `own`'s call has just returned: two equal
  // refunds, crossed. The result moves to the call it belongs to, and `holder` is what it was before:
  // still waiting, or failed when its call already failed. The money rows do not change.
  async moveAnswer(
    tx: PrismaSession,
    holder: RefundRecord,
    own: RefundRecord,
  ): Promise<RefundRecord> {
    const holderFailed = holder.failureCode === HAND_CALL_FAILED_CODE;
    requireRow(
      await tx.orm.public.Refund.where({ id: holder.id }).updateFirst({
        status: holderFailed ? RefundStatus.FAILED : RefundStatus.PENDING,
        providerRefundId: null,
        completedAt: null,
      }),
      'Refund',
    );
    return tx.orm.public.Refund.where({ id: own.id })
      .updateFirst({
        status: holder.status,
        providerRefundId: holder.providerRefundId,
        completedAt: holder.completedAt,
        failureCode: null,
      })
      .then((row) => requireRow(row, 'Refund'));
  }

  async lockUserCredit(tx: PrismaSession, userId: string): Promise<void> {
    await tx.execute(
      tx.raw.sql`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 0))`
        .affectedCount()
        .build(),
    );
  }

  async findPriceSnapshot(chargeId: string, db: PrismaSession): Promise<unknown> {
    const charge = requireRow(
      await db.orm.public.PaymentTransaction.where({ id: chargeId })
        .select('priceSnapshotJson')
        .first(),
      'PaymentTransaction',
    );
    return charge.priceSnapshotJson;
  }

  // Automatic refunds return credit that was never given, so only hand refunds are counted.
  async listOpenTopupRefunds(
    userId: string,
    db: PrismaSession,
    excludingRefundId?: string,
  ): Promise<OpenTopupRefund[]> {
    const rows = await db.orm.public.Refund.where({
      userId,
      automatic: false,
      status: RefundStatus.PENDING,
    })
      .where((refund) =>
        refund.paymentTransaction.some({ type: PaymentTransactionType.CREDIT_TOPUP }),
      )
      .with((query) =>
        excludingRefundId === undefined
          ? query
          : query.where((refund) => refund.id.neq(excludingRefundId)),
      )
      .select('amountMinor')
      .include('paymentTransaction', (paymentTransaction) =>
        paymentTransaction.select('amountMinor', 'priceSnapshotJson'),
      )
      .all();
    return rows
      .map((found) => withRelation(found, 'paymentTransaction'))
      .map((row) => ({
        amountMinor: row.amountMinor,
        chargedMinor: row.paymentTransaction.amountMinor,
        priceSnapshot: row.paymentTransaction.priceSnapshotJson,
      }));
  }

  async listUnsettledReversalCredits(
    userId: string,
    publishedSince: Date,
    db: PrismaSession,
  ): Promise<string[]> {
    const events = await outboxEventsOfUser(db.orm, userId)
      .where({ pattern: EventPattern.BILLING_CREDIT_TOPUP_REVERSED })
      .where((event) => or(event.publishedAt.isNull(), event.publishedAt.gte(publishedSince)))
      .select('payloadJson')
      .all();
    return events.map((event) => reversalEventSchema.parse(event.payloadJson).creditMicroUsd);
  }

  async prepareAutomaticCompensation(
    input: AutomaticCompensationInput,
  ): Promise<PreparedAutomaticCompensation | null> {
    return this.prisma.transaction(async (tx) => {
      const existingCharge = await tx.orm.public.PaymentTransaction.where({
        gateway: input.gateway,
        providerTransactionId: input.providerTransactionId,
      }).first();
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
        (await tx.orm.public.PaymentTransaction.create({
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
        }));

      // By charge, not by checkout: one checkout can take several payments.
      const existingRefund = await tx.orm.public.Refund.where({
        paymentTransactionId: charge.id,
        automatic: true,
      }).first();
      // A refund already open on this charge reserves the money; a second one would be rejected
      // by the database on every delivery, for ever.
      const otherRefund =
        existingRefund ??
        (await tx.orm.public.Refund.where({ paymentTransactionId: charge.id })
          .where((refund) => refund.status.in([RefundStatus.PENDING, RefundStatus.SUCCEEDED]))
          .first());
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
      await this.prisma.transaction(async (tx) => {
        const charge = await tx.orm.public.PaymentTransaction.where({
          id: paymentTransactionId,
          type: PaymentTransactionType.CHARGE,
          status: PaymentTransactionStatus.CAPTURED,
          subscriptionId: null,
        })
          .where((transaction) =>
            and(transaction.failureCode.isNotNull(), transaction.checkoutSessionId.isNotNull()),
          )
          .first();
        const checkoutSessionId = charge?.checkoutSessionId ?? null;
        if (charge === null || checkoutSessionId === null) {
          return;
        }
        const open = await tx.orm.public.Refund.where({ paymentTransactionId })
          .where((refund) =>
            or(
              refund.automatic.eq(true),
              refund.status.in([RefundStatus.PENDING, RefundStatus.SUCCEEDED]),
            ),
          )
          .first();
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
    tx: PrismaSession,
    charge: PaymentTransaction,
    source: AutomaticRefundSource,
  ): Promise<RefundRecord> {
    // The first return of a checkout keeps the short gateway key; a further payment adds its charge.
    const first = await tx.orm.public.Refund.where({
      requestedByUserId: AUTOMATIC_REFUND_ACTOR,
      idempotencyKey: `automatic:${source.checkoutSessionId}`,
    }).first();
    const suffix = first === null ? '' : `:${charge.id}`;
    return tx.orm.public.Refund.create({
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
    });
  }

  async listRetryableAutomaticCompensations(
    now: Date,
    limit: number,
  ): Promise<PreparedAutomaticCompensation[]> {
    const rows = await this.prisma.orm.public.Refund.where({
      automatic: true,
      status: RefundStatus.PENDING,
      providerRefundId: null,
    })
      .where((refund) => refund.nextAttemptAt.lte(now))
      .include('paymentTransaction')
      .orderBy((refund) => refund.nextAttemptAt.asc())
      .limit(limit)
      .all();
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
    const refund = await this.prisma.orm.public.Refund.where({ id }).first();
    const attempts = (refund?.attempts ?? 0) + 1;
    // Read outside any transaction: the values are settled first, then the row is written once.
    const limit = this.settings.get(paymentSettingsRegistry.settings.automaticRefundMaxAttempts);
    const baseMs = this.settings.get(paymentSettingsRegistry.settings.automaticRefundRetryBaseMs);
    const exhausted = attempts >= limit;
    const delayMs = baseMs * 2 ** Math.min(attempts - 1, 6);
    const written = await this.prisma.transaction(async (tx) => {
      await this.lockChargeOfRefund(tx, id);
      return tx.orm.public.Refund.where({
        id,
        status: RefundStatus.PENDING,
        providerRefundId: null,
      }).updateAndCount((row, { fns }) => ({
        status: exhausted ? RefundStatus.FAILED : RefundStatus.PENDING,
        failureCode: exhausted ? AUTOMATIC_REFUND_EXHAUSTED_CODE : failureCode,
        attempts: fns.add(row.attempts, 1),
        nextAttemptAt: exhausted ? null : new Date(Date.now() + delayMs),
      }));
    });
    if (written === 0) {
      return AutomaticAttemptOutcome.SETTLED;
    }
    return exhausted ? AutomaticAttemptOutcome.EXHAUSTED : AutomaticAttemptOutcome.DEFERRED;
  }

  /** The refund of this charge whose gateway call has no answer yet, or never got one. */
  async findOpenCall(
    chargeId: string,
    db: PrismaSession = this.prisma,
  ): Promise<RefundRecord | null> {
    return db.orm.public.Refund.where({
      paymentTransactionId: chargeId,
      status: RefundStatus.PENDING,
      providerRefundId: null,
    })
      .where((refund) => refund.failureCode.in([REFUND_ANSWER_UNKNOWN_CODE, REFUND_IN_FLIGHT_CODE]))
      .first();
  }

  // Kept PENDING, so the money stays reserved and no sweep resends it. False when a gateway event
  // finished the row while our call was open.
  async markAnswerUnknown(id: string): Promise<boolean> {
    return this.prisma.transaction(async (tx) => {
      await this.lockChargeOfRefund(tx, id);
      const written = await tx.orm.public.Refund.where({
        id,
        status: RefundStatus.PENDING,
        providerRefundId: null,
      }).updateAndCount((row, { fns }) => ({
        failureCode: REFUND_ANSWER_UNKNOWN_CODE,
        nextAttemptAt: null,
        attempts: fns.add(row.attempts, 1),
      }));
      if (written === 0) {
        await tx.orm.public.Refund.where({ id, status: RefundStatus.SUCCEEDED }).updateAndCount({
          failureCode: REFUND_ANSWER_UNKNOWN_CODE,
        });
      }
      return written > 0;
    });
  }

  // False when a gateway event finished the row while our call was failing. The failure is kept on
  // it, so a later answer for another equal refund knows this call is over.
  async markFailed(id: string, failureCode: string): Promise<boolean> {
    return this.prisma.transaction(async (tx) => {
      await this.lockChargeOfRefund(tx, id);
      const written = await tx.orm.public.Refund.where({
        id,
        status: RefundStatus.PENDING,
        providerRefundId: null,
      }).updateAndCount({ status: RefundStatus.FAILED, failureCode });
      if (written === 0) {
        await tx.orm.public.Refund.where({ id, status: RefundStatus.SUCCEEDED }).updateAndCount({
          failureCode: HAND_CALL_FAILED_CODE,
        });
      }
      return written > 0;
    });
  }

  async findForCompletion(tx: PrismaSession, id: string): Promise<RefundCompletionContext | null> {
    const row = await tx.orm.public.Refund.where({ id })
      .include('paymentTransaction')
      .include('subscription')
      .first();
    if (row === null) {
      return null;
    }
    const { paymentTransaction, subscription, ...refund } = row;
    return { refund, charge: paymentTransaction, subscription };
  }

  async markSucceeded(
    tx: PrismaSession,
    id: string,
    providerRefundId: string,
    completedAt: Date,
  ): Promise<RefundRecord> {
    return tx.orm.public.Refund.where({ id })
      .updateFirst({
        status: RefundStatus.SUCCEEDED,
        providerRefundId,
        failureCode: null,
        completedAt,
      })
      .then((row) => requireRow(row, 'Refund'));
  }

  async sumSucceededAmount(tx: PrismaSession, paymentTransactionId: string): Promise<number> {
    const aggregate = await tx.orm.public.Refund.where({
      paymentTransactionId,
      status: RefundStatus.SUCCEEDED,
    }).aggregate((agg) => ({ sumAmountMinor: agg.sum('amountMinor') }));
    return aggregate.sumAmountMinor ?? 0;
  }
}
