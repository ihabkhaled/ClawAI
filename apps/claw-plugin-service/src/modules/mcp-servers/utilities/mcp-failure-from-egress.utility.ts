import { CallEffect } from '../../../common/enums/call-effect.enum';
import { EgressErrorCode } from '../../../common/enums/egress-error-code.enum';
import { McpFailureKind } from '../../../common/enums/mcp-failure-kind.enum';
import { EgressError } from '../../egress/errors/egress.error';
import { isInternalEgressRefusal } from '../../egress/utilities/internal-egress-refusal.utility';
import { McpFailure } from '../errors/mcp-failure.error';

/**
 * Folds an egress refusal into the three things a caller may tell a user. A blocked address, a
 * failed lookup and a refused connection all read as UNREACHABLE, so the outcome never says which
 * internal host or port exists. Redirects and malformed requests read as REJECTED.
 */
export function mcpFailureFromEgress(error: unknown): McpFailure {
  if (error instanceof McpFailure) return error;
  if (!(error instanceof EgressError))
    return new McpFailure(McpFailureKind.UNREACHABLE, 'unknown', false, CallEffect.UNKNOWN);
  const detail = `${error.code}${error.detail === '' ? '' : `: ${error.detail}`}`;
  // Only the transport knows whether the request left: before TLS was up it did not.
  const effect = error.sent ? CallEffect.UNKNOWN : CallEffect.NOT_SENT;
  switch (error.code) {
    case EgressErrorCode.TIMEOUT:
      return new McpFailure(McpFailureKind.TIMEOUT, detail, false, effect);
    case EgressErrorCode.ABORTED:
      return new McpFailure(McpFailureKind.ABORTED, detail, false, effect);
    case EgressErrorCode.REDIRECT_BLOCKED:
    case EgressErrorCode.TOO_MANY_REDIRECTS:
    case EgressErrorCode.INVALID_REQUEST:
      return new McpFailure(McpFailureKind.REJECTED, detail, false, effect);
    default:
      return new McpFailure(
        McpFailureKind.UNREACHABLE,
        detail,
        isInternalEgressRefusal(error),
        effect,
      );
  }
}
