import { EgressErrorCode } from '../../../common/enums/egress-error-code.enum';
import { EGRESS_INTERNAL_BLOCK_REASONS } from '../constants/egress.constants';
import { EgressError } from '../errors/egress.error';
import { assertHostName } from './assert-public-url.utility';

/**
 * Whether an egress refusal says the target host points INSIDE our network: a DNS answer that is
 * not public, or a URL whose host is an IP literal, a local name or a single-label name. A typo, a
 * scheme, a port, a timeout or an unresolvable name is not one (ADR-233: one is a typo, ten a scan).
 */
export function isInternalEgressRefusal(error: unknown): boolean {
  if (!(error instanceof EgressError)) return false;
  if (error.code === EgressErrorCode.BLOCKED_ADDRESS) return true;
  return (
    error.code === EgressErrorCode.BLOCKED_URL &&
    error.reason !== undefined &&
    EGRESS_INTERNAL_BLOCK_REASONS.has(error.reason)
  );
}

/**
 * The host of a raw URL when it is an internal name or an IP literal, whatever scheme, port or
 * userinfo surrounds it, else null. `http://169.254.169.254/` is refused for its scheme first, so
 * the reason the guard gave cannot be trusted to say what the host was; this judges the host on
 * its own. The host is returned so a caller can log it (never the whole URL).
 */
export function internalHostOf(raw: string): string | null {
  let hostname: string;
  try {
    hostname = new URL(raw).hostname;
  } catch {
    return null;
  }
  try {
    assertHostName(hostname);
    return null;
  } catch (error: unknown) {
    return isInternalEgressRefusal(error) ? hostname : null;
  }
}
