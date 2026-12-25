import { RefundStatus } from '../../../generated/prisma';
import { AutomaticRefundState } from '../enums/automatic-refund-state.enum';

export function toAutomaticRefundState(
  refunds: readonly { status: RefundStatus; automatic: boolean }[],
): AutomaticRefundState | null {
  const automatic = refunds.filter((refund) => refund.automatic);
  if (automatic.some((refund) => refund.status === RefundStatus.PENDING)) {
    return AutomaticRefundState.PENDING;
  }
  return automatic.some((refund) => refund.status === RefundStatus.FAILED)
    ? AutomaticRefundState.NEEDS_ATTENTION
    : null;
}
