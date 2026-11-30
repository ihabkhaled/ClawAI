/**
 * The gateway gave no usable answer: unreachable, timed out, refused the token, throttled, or failed.
 * Whether the operation happened is unknown, which is why every gateway operation is safe to repeat.
 */
export class HighlightGatewayUnavailableError extends Error {
  constructor(readonly status: number | null) {
    super('the highlight worker gateway gave no usable answer');
    this.name = 'HighlightGatewayUnavailableError';
  }
}
