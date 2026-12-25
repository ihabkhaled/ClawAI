import { RefundStatus } from '../../../generated/prisma';
import {
  REFUND_ANSWER_UNKNOWN_CODE,
  REFUND_IN_FLIGHT_CODE,
} from '../constants/payment-compensation.constants';
import { type OpenCallRow } from '../types/refund.types';

/** Nobody knows what the gateway did: the answer was lost, or the caller died before it came. */
export function isUnanswered(refund: OpenCallRow, staleBefore: Date): boolean {
  if (refund.status !== RefundStatus.PENDING || refund.providerRefundId) {
    return false;
  }
  if (refund.failureCode === REFUND_ANSWER_UNKNOWN_CODE) {
    return true;
  }
  return refund.failureCode === REFUND_IN_FLIGHT_CODE && refund.updatedAt <= staleBefore;
}
