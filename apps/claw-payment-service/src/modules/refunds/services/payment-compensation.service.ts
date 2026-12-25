import { Injectable, Logger } from '@nestjs/common';
import { BillingErrorCode, BillingGateway } from '@claw/shared-types';

import { BillingException } from '../../../common/errors';
import { RefundStatus } from '../../../generated/prisma';
import { AutomaticAttemptOutcome } from '../enums/automatic-attempt-outcome.enum';
import { PaymobAdapter } from '../../gateways/paymob/paymob.adapter';
import { PaypalAdapter } from '../../gateways/paypal/paypal.adapter';
import { isGatewayRefusal } from '../../gateways/utilities/gateway-refusal.utility';
import { RefundRepository } from '../repositories/refund.repository';
import {
  type AutomaticCompensationInput,
  type PreparedAutomaticCompensation,
} from '../types/refund.types';
import { RefundCompletionService } from './refund-completion.service';

@Injectable()
export class PaymentCompensationService {
  private readonly logger = new Logger(PaymentCompensationService.name);

  constructor(
    private readonly refunds: RefundRepository,
    private readonly paypal: PaypalAdapter,
    private readonly paymob: PaymobAdapter,
    private readonly completion: RefundCompletionService,
  ) {}

  async compensate(input: AutomaticCompensationInput): Promise<void> {
    const prepared = await this.refunds.prepareAutomaticCompensation(input);
    if (prepared === null) {
      this.logger.error(
        `compensate: refused, the payment bought something session=${input.checkoutSessionId}`,
      );
      throw new BillingException(BillingErrorCode.SUBSCRIPTION_CHANGE_CONFLICT);
    }
    await this.execute(prepared);
  }

  async retry(prepared: PreparedAutomaticCompensation): Promise<void> {
    await this.execute(prepared);
  }

  private async execute(prepared: PreparedAutomaticCompensation): Promise<void> {
    const refund = prepared.refund;
    // Only an automatic refund that is still waiting is driven here. A FAILED one needs a person,
    // and a refund someone else opened on this charge is theirs.
    const isWaiting = refund.automatic && refund.status === RefundStatus.PENDING;
    if (!isWaiting || refund.providerRefundId !== null) {
      return;
    }
    // Paymob does not dedupe, so the call is claimed first: one caller, and none after a crash.
    const isPaymob = refund.gateway === BillingGateway.PAYMOB;
    if (isPaymob && !(await this.refunds.claimAutomaticCall(refund.id))) {
      return;
    }

    try {
      const provider = await this.callProvider(refund, prepared.providerTransactionId);
      const row = await this.completion.recordAnswer(refund.id, provider.refundId);
      if (provider.completed) {
        await this.completion.complete(
          row.id,
          provider.refundId,
          `compensation:${prepared.checkoutSessionId}`,
        );
      }
    } catch (error: unknown) {
      await this.recordFailedAttempt(refund, error);
    }
  }

  private async recordFailedAttempt(
    refund: PreparedAutomaticCompensation['refund'],
    error: unknown,
  ): Promise<void> {
    // Paymob has no key that makes a resend safe, so a lost answer waits for a person.
    if (refund.gateway === BillingGateway.PAYMOB && !isGatewayRefusal(error)) {
      await this.leaveUnanswered(refund.id, refund.paymentTransactionId);
      return;
    }
    const outcome = await this.refunds.markAutomaticAttemptFailed(
      refund.id,
      BillingErrorCode.GATEWAY_UNAVAILABLE,
    );
    if (outcome === AutomaticAttemptOutcome.SETTLED) {
      this.logger.warn(`compensate: already answered by the gateway refund=${refund.id}`);
      return;
    }
    this.logger.error(
      outcome === AutomaticAttemptOutcome.EXHAUSTED
        ? `compensate: REFUND NEEDS A PERSON refund=${refund.id} transaction=${refund.paymentTransactionId}`
        : `compensate: provider refund deferred refund=${refund.id}`,
    );
    throw new BillingException(BillingErrorCode.GATEWAY_UNAVAILABLE);
  }

  private async leaveUnanswered(refundId: string, transactionId: string): Promise<void> {
    if (await this.refunds.markAnswerUnknown(refundId)) {
      this.logger.error(
        `compensate: REFUND NEEDS A PERSON, no answer refund=${refundId} transaction=${transactionId}`,
      );
      throw new BillingException(BillingErrorCode.GATEWAY_UNAVAILABLE);
    }
  }

  private async callProvider(
    refund: {
      gateway: string;
      providerAmountMinor: number;
      providerCurrency: string;
      providerIdempotencyKey: string;
    },
    providerTransactionId: string,
  ): Promise<{ refundId: string; completed: boolean }> {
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
  }
}
