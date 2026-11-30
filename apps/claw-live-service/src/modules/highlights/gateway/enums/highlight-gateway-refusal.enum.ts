/** Why the gateway refused, beside a HighlightErrorCode. */
export enum HighlightGatewayRefusal {
  /** No token, a wrong token, or a gateway with no usable token of its own. */
  UNAUTHORIZED = 'HIGHLIGHT_GATEWAY_UNAUTHORIZED',
  /** The job is not running under the lease the caller named. */
  LEASE_LOST = 'HIGHLIGHT_GATEWAY_LEASE_LOST',
  /** The operation is not one this job may do: wrong shape, key, unit, model or size. */
  OUT_OF_SCOPE = 'HIGHLIGHT_GATEWAY_OUT_OF_SCOPE',
  /** The body is not the strict shape of the route. */
  INVALID_REQUEST = 'HIGHLIGHT_GATEWAY_INVALID_REQUEST',
}
