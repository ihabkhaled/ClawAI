import type { IncomingMessage } from 'node:http';

import { OWN_PASS_PUBLIC_KEYS } from '../../own-pass/public-keys';
import { OWN_PASS_MAX_TOKEN_CHARS } from '../../own-pass/own-pass.constants';
import { acceptOwnPass, MongoAcceptedPassStore } from '../../own-pass/own-pass-store';
import type { AcceptedPassStore } from '../../own-pass/own-pass-store.types';
import type { OwnPassPublicKeys } from '../../own-pass/own-pass.types';
import { clientAddress } from '../../self-protection/client-address';
import { authenticateLiveAdmin } from './authenticate-admin-request';
import { HttpError } from './http-error';
import { readCappedJsonBody } from './read-capped-json-body';
import type { RouteResult } from './admin-watchdog-alerts.routes';
import { lookupSessionState, type SessionStateLookup } from './session-state-lookup';

export interface OwnPassRouteDeps {
  /** Where accepted passes are recorded. Defaults to Mongo. */
  store?: AcceptedPassStore;
  /** Trusted public keys by actor. Read once at module load by the caller. */
  publicKeys?: OwnPassPublicKeys;
  sessions?: SessionStateLookup;
  now?: () => Date;
}

/**
 * Only the pass text is taken from the body: an
 * address or expiry sent beside it is ignored, so a caller cannot vouch for its own origin.
 */
function parseToken(body: unknown): string {
  const token = (body as { token?: unknown } | null)?.token;
  if (typeof token !== 'string' || token.trim() === '') {
    throw new HttpError(400, 'INVALID_INPUT', 'token must be a non-empty string');
  }
  if (token.length > OWN_PASS_MAX_TOKEN_CHARS) {
    throw new HttpError(400, 'INVALID_INPUT', 'token is too long');
  }
  return token;
}

/**
 * `POST /api/admin/watchdog/own-pass` — accepts one signed pass, or refuses it with a reason.
 *
 * Admin-gated like every other route here: a pass is only accepted from someone already signed in
 * as an admin, and it never appears in this service's public surface. A refusal is a 400 naming
 * the reason; the token itself is never logged, echoed or put in the response.
 */
export async function handleAcceptOwnPass(
  authorizationHeader: string | undefined,
  request: IncomingMessage,
  deps: OwnPassRouteDeps = {},
): Promise<RouteResult> {
  await authenticateLiveAdmin(authorizationHeader, deps.sessions ?? lookupSessionState);
  const token = parseToken(await readCappedJsonBody(request));
  const result = await acceptOwnPass({
    token,
    fromAddress: clientAddress(request),
    publicKeys: deps.publicKeys ?? OWN_PASS_PUBLIC_KEYS,
    nowMs: (deps.now ?? (() => new Date()))().getTime(),
    store: deps.store ?? new MongoAcceptedPassStore(),
  });
  if (!result.ok) {
    throw new HttpError(400, 'OWN_PASS_REJECTED', `Own-pass rejected: ${result.reason}`);
  }
  return {
    statusCode: 200,
    body: {
      actor: result.pass.actor,
      scopes: result.pass.scopes,
      expiresAt: result.pass.expiresAt,
    },
  };
}
