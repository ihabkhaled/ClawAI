import { Injectable } from '@nestjs/common';

import { AutomaticRefundState } from '../enums/automatic-refund-state.enum';
import { RefundRepository } from '../repositories/refund.repository';
import { type AdminRefundableTransaction } from '../types/refund.types';
import { calculateRemainingRefundableMinor } from '../utilities/refund-balance.utility';

@Injectable()
export class RefundQueryService {
  constructor(private readonly refunds: RefundRepository) {}

  async listRefundableTransactions(): Promise<AdminRefundableTransaction[]> {
    const charges = await this.refunds.listRefundableCharges();
    return charges.flatMap((charge) => {
      const remainingAmountMinor = calculateRemainingRefundableMinor(
        charge.amountMinor,
        charge.reservedAmounts,
      );
      // Nothing left to return, unless our own refund of it is still on its way.
      const isOpen =
        charge.automaticRefund === AutomaticRefundState.PENDING ||
        charge.automaticRefund === AutomaticRefundState.UNKNOWN;
      if (remainingAmountMinor === 0 && !isOpen) {
        return [];
      }
      return [
        {
          id: charge.id,
          userId: charge.userId,
          subscriptionId: charge.subscriptionId,
          gateway: charge.gateway,
          capturedAmountMinor: charge.amountMinor,
          remainingAmountMinor,
          currency: charge.currency,
          capturedAt: charge.capturedAt.toISOString(),
          automaticRefund: charge.automaticRefund,
          unansweredAmountMinor: charge.unansweredAmountMinor,
          unansweredRefundId: charge.unansweredRefundId,
        },
      ];
    });
  }
}
