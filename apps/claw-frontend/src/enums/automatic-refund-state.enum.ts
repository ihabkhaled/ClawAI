// Mirrors the payment service: what became of the refund the system owes for a refused capture.
export enum AutomaticRefundState {
  PENDING = 'PENDING',
  NEEDS_ATTENTION = 'NEEDS_ATTENTION',
  UNKNOWN = 'UNKNOWN',
}
