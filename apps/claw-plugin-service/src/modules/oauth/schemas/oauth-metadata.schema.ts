import { z } from 'zod';

import { EGRESS_URL_MAX_LENGTH } from '../../egress/constants/egress.constants';
import { OAUTH_DISCOVERY_SCOPES_MAX } from '../constants/oauth-discovery.constants';
import {
  OAUTH_EPOCH_SECONDS_MAX,
  OAUTH_SCOPE_PATTERN,
  OAUTH_TOKEN_MAX_LENGTH,
  OAUTH_TOKEN_PATTERN,
} from '../constants/oauth.constants';

const url = z.string().max(EGRESS_URL_MAX_LENGTH);
const scopes = z.array(z.string().regex(OAUTH_SCOPE_PATTERN)).max(OAUTH_DISCOVERY_SCOPES_MAX);

/** RFC 9728: the MCP server's own description of who may issue tokens for it. */
export const protectedResourceSchema = z.object({
  resource: url,
  authorization_servers: z.array(url).max(8).optional(),
  scopes_supported: scopes.optional(),
});

/** RFC 8414 / OpenID discovery: only the fields sign-in uses. Unknown fields are ignored. */
export const authorizationServerSchema = z.object({
  issuer: url,
  authorization_endpoint: url,
  token_endpoint: url,
  registration_endpoint: url.optional(),
  revocation_endpoint: url.optional(),
  code_challenge_methods_supported: z.array(z.string().max(32)).max(8).optional(),
  token_endpoint_auth_methods_supported: z.array(z.string().max(64)).max(12).optional(),
  scopes_supported: scopes.optional(),
});

const printable = z.string().min(1).max(OAUTH_TOKEN_MAX_LENGTH).regex(OAUTH_TOKEN_PATTERN);

/** RFC 7591 registration answer. */
export const registrationResponseSchema = z.object({
  client_id: printable,
  client_secret: printable.optional(),
  /** Epoch seconds; 0 means it does not expire (RFC 7591). */
  client_secret_expires_at: z.coerce.number().int().min(0).max(OAUTH_EPOCH_SECONDS_MAX).optional(),
  token_endpoint_auth_method: z.string().max(64).optional(),
  redirect_uris: z.array(url).max(16).optional(),
});

/** The sealed blob read back. Parsed again so a damaged or old blob is a miss, not a crash. */
export const storedDiscoverySchema = z.object({
  resource: url,
  issuer: url,
  authorizeUrl: url,
  tokenUrl: url,
  registrationUrl: url.nullable(),
  revocationUrl: url.nullable(),
  methodsSupported: z.array(z.string().max(64)).max(12),
  scopes,
  redirectUri: url,
  client: z
    .object({
      clientId: printable,
      clientSecret: printable.nullable(),
      tokenAuthMethod: z.enum(['CLIENT_SECRET_POST', 'CLIENT_SECRET_BASIC', 'NONE']),
      secretExpiresAt: z.number().int().nullable(),
    })
    .nullable(),
});
