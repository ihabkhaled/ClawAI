import { createHash, randomBytes } from 'node:crypto';

import { OAUTH_RANDOM_BYTES } from '../constants/oauth.constants';

export function randomOAuthValue(): string {
  return randomBytes(OAUTH_RANDOM_BYTES).toString('base64url');
}

/** RFC 7636 S256. */
export function pkceChallenge(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
