import type { OAuthOwnerKind } from '../../../common/enums/oauth-owner-kind.enum';

export type OAuthOwner = { kind: OAuthOwnerKind; userId: string; id: string };

/** A public (PKCE) client. There is no client secret anywhere. */
export type OAuthClientConfig = {
  authorizeUrl: string;
  tokenUrl: string;
  clientId: string;
  scopes: string[];
};

/** What a sign-in is aimed at. `config` is null when the target uses OAuth but cannot sign in yet. */
export type OAuthTarget = { slug: string; usesOAuth: boolean; config: OAuthClientConfig | null };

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
  expiresAt: Date;
};

export type OAuthCookie = { name: string; value: string; maxAgeMs: number };

export type OAuthStartResult = { authorizeUrl: string; expiresAt: string; cookie: OAuthCookie };

export type OAuthStartResponse = { authorizeUrl: string; expiresAt: string };

export type OAuthCallbackOutcome = { redirectTo: string; clearCookie: string | null };

/** The part of the pino request object the scrubber reads and replaces. */
export type LoggedRequest = { url?: string; query?: unknown };
