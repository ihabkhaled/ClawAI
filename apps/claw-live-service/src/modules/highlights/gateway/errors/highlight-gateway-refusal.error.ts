import type { HttpStatus } from '@nestjs/common';

import type { HighlightGatewayRefusal } from '../enums/highlight-gateway-refusal.enum';

/** The gateway refused the call. The message names the check, never a value from the request. */
export class HighlightGatewayRefusalError extends Error {
  constructor(
    readonly refusal: HighlightGatewayRefusal,
    readonly status: HttpStatus,
    reason: string,
  ) {
    super(reason);
    this.name = 'HighlightGatewayRefusalError';
  }
}
