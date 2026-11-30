import { HighlightErrorCode } from '@claw/shared-types';

import { HighlightError } from '../../contracts/errors/highlight.error';
import { HighlightGatewayRefusal } from '../../gateway/enums/highlight-gateway-refusal.enum';
import { HighlightGatewayUnavailableError } from '../errors/highlight-gateway-unavailable.error';

/**
 * A refusal without a code. A call outside the job's scope is a pipeline bug the engine retries and
 * then fails; everything else (token, throttle, server error) is "no usable answer".
 */
export function highlightGatewayFailure(
  status: number,
  refusal: HighlightGatewayRefusal | undefined,
): Error {
  return refusal === HighlightGatewayRefusal.OUT_OF_SCOPE ||
    refusal === HighlightGatewayRefusal.INVALID_REQUEST
    ? new HighlightError(HighlightErrorCode.HIGHLIGHT_INVALID_STATE)
    : new HighlightGatewayUnavailableError(status);
}
