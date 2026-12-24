import type { OAuthTokenAuthMethod } from '../../../common/enums/oauth-token-auth-method.enum';

/** What an admin sees. There is no secret field, only whether one is stored. */
export type OAuthAppView = {
  name: string;
  clientId: string;
  hasSecret: boolean;
  tokenAuthMethod: OAuthTokenAuthMethod;
  scopeSeparator: string;
  extraAuthorizeParams: Record<string, string>;
  usePkce: boolean;
  authorizeUrl: string | null;
  tokenUrl: string | null;
  revocationUrl: string | null;
  slugs: string[];
  updatedAt: string;
};

export type OAuthAppRecord = {
  id: string;
  name: string;
  clientId: string;
  secretCiphertext: string | null;
  tokenAuthMethod: OAuthTokenAuthMethod;
  scopeSeparator: string;
  extraAuthorizeParams: unknown;
  usePkce: boolean;
  authorizeUrl: string | null;
  tokenUrl: string | null;
  revocationUrl: string | null;
  slugs: string[];
  updatedAt: Date;
};

export type OAuthAppWrite = {
  name: string;
  clientId: string;
  /** Undefined keeps the stored secret; null removes it; a sealed value replaces it. */
  secretCiphertext: string | null | undefined;
  keyVersion: number;
  tokenAuthMethod: OAuthTokenAuthMethod;
  scopeSeparator: string;
  extraAuthorizeParams: Record<string, string>;
  usePkce: boolean;
  authorizeUrl: string | null;
  tokenUrl: string | null;
  revocationUrl: string | null;
  slugs: string[];
  actorId: string;
};

/** The outcome of a save: a slug another app already serves, or the saved record. */
export type OAuthAppSaveResult =
  | { kind: 'SAVED'; record: OAuthAppRecord; created: boolean }
  | { kind: 'SLUG_TAKEN'; slug: string };

/** The app a sign-in uses, with its secret opened for one request. Never serialised, never logged. */
export type ResolvedOAuthApp = {
  name: string;
  clientId: string;
  clientSecret: string | null;
  tokenAuthMethod: OAuthTokenAuthMethod;
  scopeSeparator: string;
  extraAuthorizeParams: Record<string, string>;
  usePkce: boolean;
  authorizeUrl: string | null;
  tokenUrl: string | null;
  revocationUrl: string | null;
};
