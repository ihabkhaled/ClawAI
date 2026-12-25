import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { BillingErrorCode, BillingGateway } from '@claw/shared-types';

import { BillingException } from '../../../common/errors';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { PaymobAdapter } from '../../gateways/paymob/paymob.adapter';
import { type Prisma } from '../../../generated/prisma';
import { type RefundResolutionDto } from '../dto/refund-resolution.dto';
import { GatewayRefundState } from '../enums/gateway-refund-state.enum';
import { RefundResolutionOutcome } from '../enums/refund-resolution-outcome.enum';
import { RefundRepository } from '../repositories/refund.repository';
import { type RefundRecord } from '../types/refund.types';
import { isUnanswered } from '../utilities/unanswered-refund.utility';
import { RefundCompletionService } from './refund-completion.service';
import { RefundResolutionAuditService } from './refund-resolution-audit.service';

/**
 * An admin who looked in the gateway dashboard records what became of an unanswered refund. Nothing
 * here sends money or asks a gateway to refund.
 */
@Injectable()
export class RefundResolutionService {
  private readonly logger = new Logger(RefundResolutionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly refunds: RefundRepository,
    private readonly completion: RefundCompletionService,
    private readonly paymob: PaymobAdapter,
    private readonly audit: RefundResolutionAuditService,
  ) {}

  async resolve(
    refundId: string,
    actorUserId: string,
    input: RefundResolutionDto,
  ): Promise<{ refundId: string; outcome: RefundResolutionOutcome }> {
    const reference = input.providerReference ?? null;
    await this.prisma.$transaction(async (tx) => {
      // The charge's lock: of two admins the second reads what the first wrote.
      await this.refunds.lockChargeOfRefund(tx, refundId);
      const refund = await this.requireUnanswered(refundId, tx);
      if (input.outcome === RefundResolutionOutcome.REFUNDED && reference !== null) {
        await this.book(tx, refund, reference);
      } else {
        await this.refunds.markConfirmedNotRefunded(refundId, tx);
      }
      await this.refunds.createResolution(
        {
          refundId,
          resolvedByUserId: actorUserId,
          outcome: input.outcome,
          providerReference: reference,
          note: input.note,
        },
        tx,
      );
    });
    this.logger.warn(`resolve: refund=${refundId} outcome=${input.outcome} actor=${actorUserId}`);
    this.audit.record({
      actorUserId,
      refundId,
      outcome: input.outcome,
      providerReference: reference,
      note: input.note,
    });
    return { refundId, outcome: input.outcome };
  }

  /** The gateway's read-only answer about the captured payment, shown next to the choice. */
  async gatewayState(refundId: string): Promise<{ state: GatewayRefundState }> {
    const refund = await this.refunds.findWithCharge(refundId);
    if (refund === null) {
      throw new BillingException(BillingErrorCode.REFUND_NOT_FOUND, HttpStatus.NOT_FOUND);
    }
    const { gateway, paymentTransaction: charge } = refund;
    const { checkoutSessionId, providerTransactionId } = charge;
    if (
      gateway !== BillingGateway.PAYMOB ||
      checkoutSessionId === null ||
      providerTransactionId === null
    ) {
      return { state: GatewayRefundState.NOT_AVAILABLE };
    }
    try {
      return {
        state: await this.paymob.readRefundState(checkoutSessionId, providerTransactionId),
      };
    } catch {
      this.logger.warn(`gatewayState: lookup failed refund=${refundId}`);
      return { state: GatewayRefundState.NOT_AVAILABLE };
    }
  }

  private async requireUnanswered(
    refundId: string,
    tx: Prisma.TransactionClient,
  ): Promise<RefundRecord> {
    const refund = await this.refunds.findForResolution(refundId, tx);
    if (refund === null) {
      throw new BillingException(BillingErrorCode.REFUND_NOT_FOUND, HttpStatus.NOT_FOUND);
    }
    if (!isUnanswered(refund, this.refunds.staleCallBefore())) {
      throw new BillingException(BillingErrorCode.REFUND_NOT_UNKNOWN, HttpStatus.CONFLICT);
    }
    return refund;
  }

  // Booked exactly as if the gateway's answer had arrived.
  private async book(
    tx: Prisma.TransactionClient,
    refund: RefundRecord,
    reference: string,
  ): Promise<void> {
    const holder = await this.refunds.findByProviderRefundId(refund.gateway, reference, tx);
    if (holder !== null) {
      throw new BillingException(BillingErrorCode.REFUND_REFERENCE_IN_USE, HttpStatus.CONFLICT);
    }
    await this.completion.completeInTransaction(
      tx,
      refund.id,
      reference,
      `refund-resolution:${refund.id}`,
    );
  }
}
