import { createHmac, timingSafeEqual } from 'node:crypto';

import { HIGHLIGHT_MEDIA_TOKEN_MAX_CHARS } from '../../delivery/constants/highlight-delivery.constants';
import {
  HIGHLIGHT_TIKTOK_PULL_CONTEXT,
  HIGHLIGHT_TIKTOK_PULL_PREFIX,
} from '../constants/highlight-tiktok.constants';
import { highlightTiktokPullClaimsSchema } from '../schemas/highlight-tiktok.schema';
import type { HighlightTiktokPullClaims } from '../types/highlight-tiktok.types';

function mac(secret: string, payload: string): Buffer {
  const key = createHmac('sha256', secret).update(HIGHLIGHT_TIKTOK_PULL_CONTEXT).digest();
  return createHmac('sha256', key).update(payload).digest();
}

/** `tt.<base64url(claims)>.<base64url(hmac)>`: one post, one attempt, until it expires. */
export function signHighlightTiktokPullToken(
  secret: string,
  claims: HighlightTiktokPullClaims,
): string {
  const payload = Buffer.from(
    JSON.stringify({ p: claims.postId, a: claims.attempt, e: claims.expiresAtMs }),
  ).toString('base64url');
  return `${HIGHLIGHT_TIKTOK_PULL_PREFIX}.${payload}.${mac(secret, payload).toString('base64url')}`;
}

/** The claims of a genuine, unexpired pull token; null for anything else. */
export function verifyHighlightTiktokPullToken(
  secret: string,
  token: string,
  nowMs: number,
): HighlightTiktokPullClaims | null {
  if (token.length > HIGHLIGHT_MEDIA_TOKEN_MAX_CHARS) return null;
  const [prefix, payload, signature, extra] = token.split('.', 4);
  if (prefix !== HIGHLIGHT_TIKTOK_PULL_PREFIX || !payload || !signature || extra !== undefined) {
    return null;
  }
  const expected = mac(secret, payload);
  const given = Buffer.from(signature, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  const claims = highlightTiktokPullClaimsSchema.safeParse(raw);
  return claims.success && claims.data.e > nowMs
    ? { postId: claims.data.p, attempt: claims.data.a, expiresAtMs: claims.data.e }
    : null;
}
