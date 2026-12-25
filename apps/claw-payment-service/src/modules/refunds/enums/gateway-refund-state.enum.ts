// What the gateway's own read-only lookup says about the captured payment. A hint, never a verdict.
export enum GatewayRefundState {
  REFUND_SHOWN = 'REFUND_SHOWN',
  NO_REFUND_SHOWN = 'NO_REFUND_SHOWN',
  NOT_AVAILABLE = 'NOT_AVAILABLE',
}
