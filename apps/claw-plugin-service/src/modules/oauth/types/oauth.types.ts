import type { OAuthOwnerKind } from '../../../common/enums/oauth-owner-kind.enum';
import type { OAuthTokenAuthMethod } from '../../../common/enums/oauth-token-auth-method.enum';

export type OAuthOwner = { kind: OAuthOwnerKind; userId: string; id: string };

/**
 * Where and how one sign-in goes. Without the optional fields it is a public (PKCE) client. An admin's app
 * or a discovered registration adds a secret and the provider's own rules. The secret lives only inside
 * this object for the length of one request: it is never logged, stored back or put in an error.
 */
export type OAuthClientConfig = {
  authorizeUrl: string;
  tokenUrl: string;
  clientId: string;
  scopes: string[];
  clientSecret?: string | null;
  tokenAuthMethod?: OAuthTokenAuthMethod;
  scopeSeparator?: string;
  extraAuthorizeParams?: Record<string, string>;
  /** False only for a provider that rejects PKCE parameters. Absent means on. */
  usePkce?: boolean;
  /** The MCP server the token is for (RFC 8707); sent on authorize, exchange and refresh. */
  resource?: string;
  /** The authorization server's issuer: the callback's `iss` must equal it when it is sent (RFC 9207). */
  issuer?: string;
  revocationUrl?: string | null;
};

/** What a sign-in is aimed at. `config` is null when the target uses OAuth but cannot sign in yet. */
export type OAuthTarget = { slug: string; usesOAuth: boolean; config: OAuthClientConfig | null };

/** The form body and the headers of one request to a token or revocation endpoint. */
export type TokenRequestParts = { body: string; headers: Record<string, string> };

export type ManifestOAuth = {
  authorizeUrl?: string | undefined;
  tokenUrl?: string | undefined;
  scopes: string[];
  clientId?: string | undefined;
  discovery?: true | undefined;
};

export type OAuthTokenSet = {
  accessToken: string;
  refreshToken: string | null;
  expiresInSeconds: number | null;
};

export type OAuthCodeExchange = { code: string; verifier: string; redirectUri: string };

export type StoredOAuthCredential = {
  ciphertext: string;
  refreshCiphertext: string | null;
  expiresAt: Date | null;
};

export type SealedTokenSet = StoredOAuthCredential & { keyVersion: number };

export type OAuthStateRecord = {
  stateHash: string;
  userId: string;
  installId: string | null;
  serverId: string | null;
  verifierCiphertext: string;
  browserHash: string;
  connectRequestId: string | null;
  issuer: string | null;
  expiresAt: Date;
};

export type OAuthCookie = { name: string; value: string; maxAgeMs: number };

export type OAuthStartResult = { authorizeUrl: string; expiresAt: string; cookie: OAuthCookie };

export type OAuthStartResponse = { authorizeUrl: string; expiresAt: string };

export type OAuthCallbackOutcome = { redirectTo: string; clearCookie: string | null };

/** What the optional start call may carry: the connect request this sign-in will finish. */
export type OAuthStartOptions = { connectRequestId?: string };

/** What a finished or failed sign-in tells whoever started it from a connect request. */
export type OAuthSignInFinished = {
  connectRequestId: string;
  userId: string;
  slug: string;
  installId: string | null;
  serverId: string | null;
  /** DENIED: the user said no at the provider. FAILED: anything technical (a bad answer, a failed exchange, no settings). */
  outcome: 'CONNECTED' | 'DENIED' | 'FAILED';
};

/** The port K3's connect-requests module implements. Absent, the sign-in simply finishes on its own. */
export type OAuthSignInListener = {
  onSignInFinished(event: OAuthSignInFinished): Promise<void>;
};

/** The part of the pino request object the scrubber reads and replaces. */
export type LoggedRequest = { url?: string; query?: unknown };
