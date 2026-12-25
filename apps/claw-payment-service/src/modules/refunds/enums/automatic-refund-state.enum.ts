// What the automatic refund of a charge is doing, for the admin list.
export enum AutomaticRefundState {
  PENDING = 'PENDING',
  NEEDS_ATTENTION = 'NEEDS_ATTENTION',
  // A refund, automatic or by hand, whose gateway answer never arrived: check the gateway.
  UNKNOWN = 'UNKNOWN',
}
