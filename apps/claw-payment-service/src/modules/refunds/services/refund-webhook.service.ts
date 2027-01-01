import { HttpStatus, Injectable } from '@nestjs/common';
import { BillingErrorCode } from '@claw/shared-types';

import { BillingException } from '../../../common/errors';
import { type PrismaSession } from '../../../generated/prisma/client';
import { RefundStatus } from '../../../generated/prisma';
import { type ReversalRequest } from '../../webhooks/types/reversal.types';
import { RefundRepository } from '../repositories/refund.repository';
import { RefundCompletionService } from './refund-completion.service';
import {
  PROVIDER_ACTOR_PREFIX,
  PROVIDER_REFUND_REASON,
} from '../constants/payment-compensation.constants';
import { type RefundableCharge } from '../types/refund.types';

@Injectable()
export class RefundWebhookService {
  constructor(
    private readonly refunds: RefundRepository,
    private readonly completion: RefundCompletionService,
  ) {}

  async apply(request: ReversalRequest): Promise<boolean> {
    const providerRefundId = request.providerTransactionId ?? request.correlationId;
    return this.completion.withChargeLock(request.originalTransactionId, (tx) =>
      this.applyLocked(tx, providerRefundId, request),
    );
  }

  // Looked up and written under the charge's lock, so our own call's answer cannot land between.
  private async applyLocked(
    tx: PrismaSession,
    providerRefundId: string,
    request: ReversalRequest,
  ): Promise<boolean> {
    const existing = await this.refunds.findByProviderRefundId(
      request.gateway,
      providerRefundId,
      tx,
    );
    if (existing?.status === RefundStatus.SUCCEEDED) {
      return false;
    }
    const refundId = existing?.id ?? (await this.rowForEvent(tx, providerRefundId, request));
    await this.completion.completeInTransaction(
      tx,
      refundId,
      providerRefundId,
      request.correlationId,
    );
    return true;
  }

  // Our own refund can still be waiting (its call is open, failed or lost its answer). It already
  // reserves this money, so the gateway's event completes it instead of recording a second one.
  private async rowForEvent(
    tx: PrismaSession,
    providerRefundId: string,
    request: ReversalRequest,
  ): Promise<string> {
    const charge = await this.requireMatchingCharge(tx, request);
    const pending = await this.refunds.findUnaccepted(charge.id, request.amountMinor, tx);
    if (pending !== null) {
      return pending.id;
    }
    const reservation = await this.refunds.reserve(
      {
        requestedByUserId: `${PROVIDER_ACTOR_PREFIX}${request.gateway}`,
        paymentTransactionId: charge.id,
        amountMinor: request.amountMinor,
        idempotencyKey: `webhook:${providerRefundId}`,
        providerIdempotencyKey: providerRefundId,
        reason: PROVIDER_REFUND_REASON,
        charge,
        providerAmountMinor: request.providerAmountMinor ?? request.amountMinor,
        providerCurrency: request.providerCurrency ?? request.currency,
      },
      tx,
    );
    return reservation.id;
  }

  private async requireMatchingCharge(
    tx: PrismaSession,
    request: ReversalRequest,
  ): Promise<RefundableCharge> {
    const charge = await this.refunds.findCapturedCharge(request.originalTransactionId, tx);
    if (charge === null) {
      throw new BillingException(BillingErrorCode.PAYMENT_REFERENCE_MISMATCH, HttpStatus.CONFLICT);
    }
    if (
      charge.subscriptionId !== request.subscriptionId ||
      charge.userId !== request.userId ||
      charge.gateway !== request.gateway ||
      charge.currency !== request.currency
    ) {
      throw new BillingException(BillingErrorCode.PAYMENT_REFERENCE_MISMATCH, HttpStatus.CONFLICT);
    }
    return charge;
  }
}
