import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  BillingErrorCode,
  BillingGateway,
  PaymentTransactionType,
  type RefundView,
} from '@claw/shared-types';

import { BillingException } from '../../../common/errors';
import { PaymobAdapter } from '../../gateways/paymob/paymob.adapter';
import { PaypalAdapter } from '../../gateways/paypal/paypal.adapter';
import { isGatewayRefusal } from '../../gateways/utilities/gateway-refusal.utility';
import { PAYPAL_RESEND_WINDOW_MS } from '../constants/payment-compensation.constants';
import { RefundRepository } from '../repositories/refund.repository';
import { RefundCompletionService } from '../services/refund-completion.service';
import { TopupRefundCapService } from '../services/topup-refund-cap.service';
import {
  type RefundableCharge,
  type RefundRecord,
  type RequestRefundInput,
} from '../types/refund.types';
import {
  calculateProviderRefundMinor,
  calculateRemainingRefundableMinor,
} from '../utilities/refund-balance.utility';
import { isUnanswered } from '../utilities/unanswered-refund.utility';
import { toRefundView } from '../utilities/refund-view.utility';

@Injectable()
export class RefundManager {
  private readonly logger = new Logger(RefundManager.name);

  constructor(
    private readonly refunds: RefundRepository,
    private readonly paypal: PaypalAdapter,
    private readonly paymob: PaymobAdapter,
    private readonly completion: RefundCompletionService,
    private readonly topupCap: TopupRefundCapService,
  ) {}

  async request(input: RequestRefundInput): Promise<RefundView> {
    const existing = await this.refunds.findByIdempotencyKey(
      input.requestedByUserId,
      input.idempotencyKey,
    );
    if (existing !== null) {
      RefundManager.assertIdempotentReplay(existing, input);
      return isUnanswered(existing, this.refunds.staleCallBefore())
        ? this.resolveUnanswered(existing, input)
        : toRefundView(existing);
    }

    RefundManager.assertRequestedAmount(input.amountMinor);
    const charge = await this.refunds.findCapturedCharge(input.paymentTransactionId);
    if (charge === null) {
      throw new BillingException(
        BillingErrorCode.REFUND_TRANSACTION_NOT_REFUNDABLE,
        HttpStatus.CONFLICT,
      );
    }
    const open = await this.refunds.findOpenCall(charge.id);
    if (open !== null) {
      return this.answerOpenCall(open, input);
    }
    let reservation: RefundRecord;
    try {
      reservation = await this.reserveRefund(input, charge);
    } catch (error: unknown) {
      // A second click with the same key lost the race: it gets the first one's refund.
      const first = await this.refunds.findByIdempotencyKey(
        input.requestedByUserId,
        input.idempotencyKey,
      );
      if (first === null) {
        throw error;
      }
      RefundManager.assertIdempotentReplay(first, input);
      return toRefundView(first);
    }
    return this.send(reservation, charge.providerTransactionId, input.idempotencyKey);
  }

  // This charge has a call without an answer: no second refund starts beside it.
  private async answerOpenCall(open: RefundRecord, input: RequestRefundInput): Promise<RefundView> {
    const isSameClick =
      open.requestedByUserId === input.requestedByUserId &&
      open.idempotencyKey === input.idempotencyKey;
    if (isSameClick) {
      return toRefundView(open);
    }
    if (!isUnanswered(open, this.refunds.staleCallBefore())) {
      throw RefundManager.inProgressError();
    }
    return this.resolveUnanswered(open, input);
  }

  /**
   * A refund with no answer is never followed by a second one. PayPal can be asked again under the
   * same request id, which pays at most once; Paymob cannot, so a person checks the dashboard.
   */
  private async resolveUnanswered(
    refund: RefundRecord,
    input: RequestRefundInput,
  ): Promise<RefundView> {
    const isSameRefund =
      refund.paymentTransactionId === input.paymentTransactionId &&
      refund.amountMinor === input.amountMinor;
    const charge = await this.refunds.findCapturedCharge(refund.paymentTransactionId);
    const isRemembered = refund.createdAt.getTime() > Date.now() - PAYPAL_RESEND_WINDOW_MS;
    const canResend = refund.gateway === BillingGateway.PAYPAL && !refund.automatic;
    if (!canResend || !isRemembered) {
      throw RefundManager.dashboardError();
    }
    if (!isSameRefund || charge === null) {
      throw RefundManager.unansweredError(refund.gateway);
    }
    // A top-up is checked against the unspent credit again: it may have been used meanwhile.
    const isClaimed =
      charge.type === PaymentTransactionType.CREDIT_TOPUP
        ? await this.topupCap.claimResendWithinUnspentCredit(refund, charge)
        : await this.refunds.claimResend(refund.id);
    if (!isClaimed) {
      throw RefundManager.inProgressError();
    }
    return this.send(refund, charge.providerTransactionId, input.idempotencyKey, true);
  }

  private async reserveRefund(
    input: RequestRefundInput,
    charge: RefundableCharge,
  ): Promise<RefundRecord> {
    const reserved = await this.refunds.listReservedAmounts(charge.id);
    const remaining = calculateRemainingRefundableMinor(charge.amountMinor, reserved);
    if (input.amountMinor > remaining) {
      throw new BillingException(
        BillingErrorCode.REFUND_AMOUNT_EXCEEDS_REMAINING,
        HttpStatus.CONFLICT,
      );
    }
    const reservedProvider = await this.refunds.listReservedProviderAmounts(charge.id);
    const providerAmountMinor = calculateProviderRefundMinor(
      charge.amountMinor,
      charge.providerAmountMinor,
      input.amountMinor,
      remaining,
      reservedProvider,
    );

    const reserveInput = {
      ...input,
      charge,
      providerAmountMinor,
      providerCurrency: charge.providerCurrency,
      providerIdempotencyKey: `refund:${randomUUID()}`,
    };
    const reservation =
      charge.type === PaymentTransactionType.CREDIT_TOPUP
        ? await this.topupCap.reserveWithinUnspentCredit(reserveInput)
        : await this.refunds.reserveForCall(reserveInput);
    if (reservation === null) {
      throw RefundManager.inProgressError();
    }
    return reservation;
  }

  private async send(
    reservation: RefundRecord,
    providerTransactionId: string,
    correlationId: string,
    isResend = false,
  ): Promise<RefundView> {
    const providerResult = await this.callProvider(reservation, providerTransactionId, isResend);
    // Saved first, under the charge's lock, so the answer lands on the right row.
    const row = await this.completion.recordAnswer(reservation.id, providerResult.refundId);
    return toRefundView(
      providerResult.completed
        ? await this.completion.complete(row.id, providerResult.refundId, correlationId)
        : row,
    );
  }

  private async callProvider(
    refund: RefundRecord,
    providerTransactionId: string,
    isResend: boolean,
  ): Promise<{ refundId: string; completed: boolean }> {
    try {
      if (refund.gateway === BillingGateway.PAYPAL) {
        const result = await this.paypal.refundCapture(
          providerTransactionId,
          refund.providerAmountMinor,
          refund.providerCurrency,
          refund.providerIdempotencyKey,
        );
        return { refundId: result.refundId, completed: result.status === 'COMPLETED' };
      }
      if (refund.gateway === BillingGateway.PAYMOB) {
        const result = await this.paymob.refund(
          providerTransactionId,
          refund.providerAmountMinor,
          refund.providerIdempotencyKey,
        );
        return { refundId: result.refundId, completed: true };
      }
      throw new BillingException(BillingErrorCode.GATEWAY_NOT_CONFIGURED);
    } catch (error: unknown) {
      // A refusal of a resend says nothing about the first call, which may have paid.
      const isRefused = !isResend && isGatewayRefusal(error);
      const stillOpen = isRefused
        ? await this.refunds.markFailed(refund.id, BillingErrorCode.GATEWAY_UNAVAILABLE)
        : await this.refunds.markAnswerUnknown(refund.id);
      if (!stillOpen) {
        // An event recorded a refund of this amount, ours or one made at the gateway. Which one is
        // not known, so this call is not reported as done.
        this.logger.error(`callProvider: failed, but an event closed refund=${refund.id}`);
        throw new BillingException(BillingErrorCode.GATEWAY_UNAVAILABLE, HttpStatus.CONFLICT, {
          recordedByGatewayEvent: true,
        });
      }
      if (!isRefused) {
        this.logger.error(`callProvider: no answer, check the gateway refund=${refund.id}`);
        throw RefundManager.unansweredError(refund.gateway);
      }
      await this.refunds.restoreAutomaticRefund(refund.paymentTransactionId);
      this.logger.error(`callProvider: failed refund=${refund.id}`);
      throw new BillingException(BillingErrorCode.GATEWAY_UNAVAILABLE, HttpStatus.BAD_GATEWAY);
    }
  }

  private static unansweredError(gateway: string): BillingException {
    return gateway !== BillingGateway.PAYPAL
      ? RefundManager.dashboardError()
      : new BillingException(BillingErrorCode.REFUND_OUTCOME_UNKNOWN, HttpStatus.CONFLICT);
  }

  private static dashboardError(): BillingException {
    return new BillingException(
      BillingErrorCode.REFUND_CHECK_GATEWAY_DASHBOARD,
      HttpStatus.CONFLICT,
    );
  }

  private static inProgressError(): BillingException {
    return new BillingException(BillingErrorCode.REFUND_IN_PROGRESS, HttpStatus.CONFLICT);
  }

  private static assertRequestedAmount(amountMinor: number): void {
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
      throw new BillingException(BillingErrorCode.REFUND_AMOUNT_INVALID);
    }
  }

  private static assertIdempotentReplay(existing: RefundRecord, input: RequestRefundInput): void {
    if (
      existing.paymentTransactionId !== input.paymentTransactionId ||
      existing.amountMinor !== input.amountMinor ||
      existing.reason !== input.reason
    ) {
      throw new BillingException(BillingErrorCode.IDEMPOTENCY_KEY_REUSED, HttpStatus.CONFLICT);
    }
  }
}
