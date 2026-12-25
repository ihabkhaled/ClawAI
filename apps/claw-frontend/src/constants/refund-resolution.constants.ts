import { GatewayRefundState } from '@/enums/gateway-refund-state.enum';
import { RefundResolutionOutcome } from '@/enums/refund-resolution-outcome.enum';

export const GATEWAY_REFUND_STATE_LABEL_KEYS: Record<GatewayRefundState, string> = {
  [GatewayRefundState.REFUND_SHOWN]: 'adminRefunds.gatewayRefundShown',
  [GatewayRefundState.NO_REFUND_SHOWN]: 'adminRefunds.gatewayNoRefundShown',
  [GatewayRefundState.NOT_AVAILABLE]: 'adminRefunds.gatewayNotAvailable',
};

export const REFUND_RESOLUTION_OUTCOME_LABEL_KEYS: Record<RefundResolutionOutcome, string> = {
  [RefundResolutionOutcome.REFUNDED]: 'adminRefunds.resolveRefunded',
  [RefundResolutionOutcome.NOT_REFUNDED]: 'adminRefunds.resolveNotRefunded',
};

// invariant(wire): the server refuses a shorter reference or note.
export const MIN_REFERENCE_LENGTH = 3;
// invariant(wire): the server refuses a shorter reference or note.
export const MIN_NOTE_LENGTH = 4;
