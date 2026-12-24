import { z } from 'zod';

import { EGRESS_URL_MAX_LENGTH } from '../../egress/constants/egress.constants';
import {
  OAUTH_CLIENT_ID_PATTERN,
  OAUTH_SCOPE_PATTERN,
  OAUTH_SCOPES_MAX,
} from '../constants/oauth.constants';

/** What a user gives for their own server. The URL rules (public https) are applied by the service. */
export const oauthClientConfigSchema = z.strictObject({
  authorizeUrl: z.string().max(EGRESS_URL_MAX_LENGTH),
  tokenUrl: z.string().max(EGRESS_URL_MAX_LENGTH),
  clientId: z.string().regex(OAUTH_CLIENT_ID_PATTERN),
  scopes: z.array(z.string().regex(OAUTH_SCOPE_PATTERN)).max(OAUTH_SCOPES_MAX).default([]),
});

/**
 * "Find the sign-in addresses yourself": the server publishes them (MCP authorization discovery). The
 * optional scopes replace the ones the server lists.
 */
export const oauthDiscoverSchema = z.strictObject({
  discover: z.literal(true),
  scopes: z.array(z.string().regex(OAUTH_SCOPE_PATTERN)).max(OAUTH_SCOPES_MAX).default([]),
});

export type OAuthDiscoverMarker = z.infer<typeof oauthDiscoverSchema>;
