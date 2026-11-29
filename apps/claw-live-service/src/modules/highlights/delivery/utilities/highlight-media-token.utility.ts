import { createHmac, timingSafeEqual } from 'node:crypto';

import {
  HIGHLIGHT_MEDIA_TOKEN_CONTEXT,
  HIGHLIGHT_MEDIA_TOKEN_MAX_CHARS,
} from '../constants/highlight-delivery.constants';
import { highlightMediaClaimsSchema } from '../schemas/highlight-media-claims.schema';
import type { HighlightMediaClaims } from '../types/highlight-delivery.types';

/**
 * A key of its own, derived from `secret`: a media signature can never pass as a session token or
 * any other signature made with the same secret, and none of those passes as a media token.
 */
function mac(secret: string, payload: string): Buffer {
  const key = createHmac('sha256', secret).update(HIGHLIGHT_MEDIA_TOKEN_CONTEXT).digest();
  return createHmac('sha256', key).update(payload).digest();
}

/** `<base64url(claims)>.<base64url(hmac)>` */
export function signHighlightMediaToken(secret: string, claims: HighlightMediaClaims): string {
  const payload = Buffer.from(
    JSON.stringify({
      u: claims.userId,
      c: claims.clipId,
      a: claims.assetId,
      d: claims.disposition,
      e: claims.expiresAtMs,
    }),
  ).toString('base64url');
  return `${payload}.${mac(secret, payload).toString('base64url')}`;
}

/** The claims of a genuine, unexpired token; null for anything else. Constant-time comparison. */
export function verifyHighlightMediaToken(
  secret: string,
  token: string,
  nowMs: number,
): HighlightMediaClaims | null {
  if (token.length > HIGHLIGHT_MEDIA_TOKEN_MAX_CHARS) return null;
  const [payload, signature, extra] = token.split('.', 3);
  if (!payload || !signature || extra !== undefined) return null;
  const expected = mac(secret, payload);
  const given = Buffer.from(signature, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  const claims = highlightMediaClaimsSchema.safeParse(raw);
  if (!claims.success || claims.data.e <= nowMs) return null;
  const { u, c, a, d, e } = claims.data;
  return { userId: u, clipId: c, assetId: a, disposition: d, expiresAtMs: e };
}
