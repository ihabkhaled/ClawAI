import { createHash, timingSafeEqual } from 'node:crypto';

import {
  HIGHLIGHT_GATEWAY_AUTH_SCHEME,
  HIGHLIGHT_GATEWAY_MAX_AUTHORIZATION_CHARS,
} from '../constants/highlight-gateway.constants';

/** Equal-length digests, so the comparison takes the same time whatever was sent. */
function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

/**
 * True only for `HighlightWorker <the worker token>`. A gateway with no token, or one whose token
 * equals the inter-service token (which would mean the worker holds that one), opens nothing.
 */
export function isHighlightWorkerAuthorization(
  authorization: unknown,
  workerToken: string | undefined,
  interServiceToken: string,
): boolean {
  if (workerToken === undefined || workerToken.length === 0) return false;
  if (workerToken === interServiceToken) return false;
  if (typeof authorization !== 'string') return false;
  if (authorization.length > HIGHLIGHT_GATEWAY_MAX_AUTHORIZATION_CHARS) return false;
  if (!authorization.startsWith(HIGHLIGHT_GATEWAY_AUTH_SCHEME)) return false;
  const presented = authorization.slice(HIGHLIGHT_GATEWAY_AUTH_SCHEME.length);
  return timingSafeEqual(digest(presented), digest(workerToken));
}
