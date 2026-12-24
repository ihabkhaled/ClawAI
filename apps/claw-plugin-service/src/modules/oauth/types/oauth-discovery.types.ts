import type { OAuthTokenAuthMethod } from '../../../common/enums/oauth-token-auth-method.enum';

/**
 * What discovery learned about one MCP server and the client we hold for it. Sealed whole in the
 * database; the client secret never leaves this shape except into one token request.
 */
export type DiscoveredOAuth = {
  /** The MCP server address the token is for (RFC 8707). */
  resource: string;
  issuer: string;
  authorizeUrl: string;
  tokenUrl: string;
  registrationUrl: string | null;
  revocationUrl: string | null;
  /** Methods the server accepts, used to ask for the best one when registering. */
  methodsSupported: string[];
  scopes: string[];
  client: DiscoveredClient | null;
  /** The redirect address the client was registered with. A different one means register again. */
  redirectUri: string;
};

export type DiscoveredClient = {
  clientId: string;
  clientSecret: string | null;
  tokenAuthMethod: OAuthTokenAuthMethod;
  /** Epoch milliseconds, or null when it does not expire. */
  secretExpiresAt: number | null;
};

export type StoredDiscovery = { sealed: string; expiresAt: Date };

export type DiscoveryWrite = { sealed: string; keyVersion: number; expiresAt: Date };

/** The protected resource's pointer to its authorization server, after every check. */
export type ResourceMetadataResult = { issuer: string; scopes: string[] };

export type DiscoveryJson = { status: number; challenge: string | null; json: unknown };

/** An authorization server's metadata after every check: only the fields sign-in uses. */
export type IssuerMetadata = {
  issuer: string;
  authorizeUrl: string;
  tokenUrl: string;
  registrationUrl: string | null;
  revocationUrl: string | null;
  methodsSupported: string[];
  scopes: string[];
};
