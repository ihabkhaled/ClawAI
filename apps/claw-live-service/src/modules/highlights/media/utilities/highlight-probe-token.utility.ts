// The probe token: `h1.<base64url claims>.<base64url HMAC-SHA256>`. Signed, not encrypted: it
// carries only what its own user pasted and what the probe read.

import { createHmac, timingSafeEqual } from 'node:crypto';

import type { HighlightProbeClaims } from '../../contracts/types/highlight-media.types';
import {
  HIGHLIGHT_PROBE_TOKEN_KEY_LABEL,
  HIGHLIGHT_PROBE_TOKEN_LIMIT_CHARS,
  HIGHLIGHT_PROBE_TOKEN_VERSION,
} from '../constants/highlight-source.constants';
import { highlightProbeClaimsSchema } from '../schemas/highlight-probe-claims.schema';

/** A key used for nothing else, derived from the service secret. */
export function highlightProbeTokenKey(secret: string): Buffer {
  return createHmac('sha256', secret).update(HIGHLIGHT_PROBE_TOKEN_KEY_LABEL).digest();
}

function signature(key: Buffer, signed: string): Buffer {
  return createHmac('sha256', key).update(signed).digest();
}

/** The token, or null when it would be longer than jobs accepts. */
export function signHighlightProbeToken(claims: HighlightProbeClaims, key: Buffer): string | null {
  const { expiresAt, ...rest } = claims;
  const payload = Buffer.from(
    JSON.stringify({ ...rest, expiresAtMs: expiresAt.getTime() }),
  ).toString('base64url');
  const signed = `${HIGHLIGHT_PROBE_TOKEN_VERSION}.${payload}`;
  const token = `${signed}.${signature(key, signed).toString('base64url')}`;
  return token.length <= HIGHLIGHT_PROBE_TOKEN_LIMIT_CHARS ? token : null;
}

function decode(payload: string): unknown {
  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

/**
 * The claims of a token this service signed for `userId` and that has not expired; null otherwise.
 * The length is checked first and the payload is parsed only after the signature matched.
 */
export function readHighlightProbeTokenClaims(
  token: string,
  userId: string,
  key: Buffer,
  now: Date,
): HighlightProbeClaims | null {
  if (token.length > HIGHLIGHT_PROBE_TOKEN_LIMIT_CHARS) return null;
  const [version, payload, given, ...extra] = token.split('.', 4);
  const shaped = version === HIGHLIGHT_PROBE_TOKEN_VERSION && extra.length === 0;
  if (!shaped || !payload || !given) return null;
  const expected = signature(key, `${version}.${payload}`);
  const received = Buffer.from(given, 'base64url');
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null;
  const parsed = highlightProbeClaimsSchema.safeParse(decode(payload));
  if (!parsed.success) return null;
  const { expiresAtMs, ...claims } = parsed.data;
  const usable = claims.userId === userId && expiresAtMs > now.getTime();
  return usable ? { ...claims, expiresAt: new Date(expiresAtMs) } : null;
}
