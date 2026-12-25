import { BillingGateway } from '@claw/shared-types';

import { RefundStatus } from '../../../generated/prisma';
import { PAYPAL_RESEND_WINDOW_MS } from '../constants/payment-compensation.constants';
import { AutomaticRefundState } from '../enums/automatic-refund-state.enum';
import { type ListedRefund } from '../types/refund.types';
import { isUnanswered } from './unanswered-refund.utility';

export function toAutomaticRefundState(
  refunds: readonly ListedRefund[],
  staleBefore: Date,
): AutomaticRefundState | null {
  if (refunds.some((refund) => isUnanswered(refund, staleBefore))) {
    return AutomaticRefundState.UNKNOWN;
  }
  const automatic = refunds.filter((refund) => refund.automatic);
  if (automatic.some((refund) => refund.status === RefundStatus.PENDING)) {
    return AutomaticRefundState.PENDING;
  }
  return automatic.some((refund) => refund.status === RefundStatus.FAILED)
    ? AutomaticRefundState.NEEDS_ATTENTION
    : null;
}

/** The amount of an unanswered PayPal hand refund that may still be asked again. */
export function toResendableAmountMinor(
  gateway: string,
  refunds: readonly ListedRefund[],
  staleBefore: Date,
): number | null {
  if (gateway !== BillingGateway.PAYPAL) {
    return null;
  }
  const forgotten = Date.now() - PAYPAL_RESEND_WINDOW_MS;
  const open = refunds.find(
    (refund) =>
      !refund.automatic &&
      isUnanswered(refund, staleBefore) &&
      refund.createdAt.getTime() > forgotten,
  );
  return open?.amountMinor ?? null;
}
