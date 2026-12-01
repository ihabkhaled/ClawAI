import { HighlightErrorCode } from '@claw/shared-types';

import { HighlightError } from '../../contracts/errors/highlight.error';
import { HighlightGatewayUnavailableError } from '../../worker/errors/highlight-gateway-unavailable.error';
import { HIGHLIGHT_OUTAGE_NETWORK_CODES } from '../constants/highlight-engine-runtime.constants';

/** True when a request failed on the network: the service on the other end did not answer. */
function isNetworkFailure(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const { cause } = error;
  return (
    typeof cause === 'object' &&
    cause !== null &&
    'code' in cause &&
    typeof cause.code === 'string' &&
    HIGHLIGHT_OUTAGE_NETWORK_CODES.includes(cause.code)
  );
}

/**
 * The retry code of a thrown unit. An unreachable dependency gets an outage code, so the unit
 * waits for it (ADR-250); anything else that is not a coded failure is an ordinary stage failure.
 */
export function highlightThrownRetryCode(error: unknown): HighlightErrorCode {
  if (error instanceof HighlightError) return error.code;
  return error instanceof HighlightGatewayUnavailableError || isNetworkFailure(error)
    ? HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE
    : HighlightErrorCode.HIGHLIGHT_STAGE_FAILED;
}
