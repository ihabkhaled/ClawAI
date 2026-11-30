import { HttpStatus } from '@nestjs/common';

import { HighlightGatewayRefusal } from '../enums/highlight-gateway-refusal.enum';
import { HighlightGatewayRefusalError } from '../errors/highlight-gateway-refusal.error';

export function highlightLeaseRefusal(reason: string): HighlightGatewayRefusalError {
  return new HighlightGatewayRefusalError(
    HighlightGatewayRefusal.LEASE_LOST,
    HttpStatus.CONFLICT,
    reason,
  );
}

export function highlightScopeRefusal(reason: string): HighlightGatewayRefusalError {
  return new HighlightGatewayRefusalError(
    HighlightGatewayRefusal.OUT_OF_SCOPE,
    HttpStatus.UNPROCESSABLE_ENTITY,
    reason,
  );
}
