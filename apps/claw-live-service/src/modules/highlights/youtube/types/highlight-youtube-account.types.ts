import type { HighlightPolicySettings } from '@claw/shared-types';

import type {
  HighlightOauthState,
  HighlightYoutubeAccount,
  HighlightYoutubeAppConfig,
} from '../../../../generated/prisma';
import type { HighlightAccountLinkKind } from '../enums/highlight-account-link-kind.enum';

export type HighlightStoredYoutubeApp = HighlightYoutubeAppConfig;
export type HighlightStoredAccount = HighlightYoutubeAccount;
export type HighlightStoredOauthState = HighlightOauthState;

export type HighlightYoutubeCredentials = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  enabled: boolean;
};

/** What publishing needs, present only while it is open. */
export type HighlightPublishingGate = {
  policy: HighlightPolicySettings;
  credentials: HighlightYoutubeCredentials;
};

export type HighlightYoutubeAppWrite = {
  clientId: string;
  clientSecretCipher: string;
  redirectUri: string;
  enabled: boolean;
  updatedBy: string;
};

export type HighlightNewOauthState = {
  stateHash: string;
  userId: string;
  pkceVerifierCipher: string;
  consentVersion: string;
  expiresAt: Date;
};

export type HighlightAccountLink = {
  userId: string;
  channelId: string;
  channelTitle: string;
  refreshTokenCipher: string;
  scopes: string[];
  consentVersion: string | null;
  /** When the user accepted that consent version. */
  consentedAt: Date;
  at: Date;
  maxAccounts: number;
};

export type HighlightAccountLinkResult =
  | { kind: HighlightAccountLinkKind.LINKED; account: HighlightStoredAccount }
  | { kind: HighlightAccountLinkKind.CHANNEL_TAKEN }
  | { kind: HighlightAccountLinkKind.TOO_MANY };

export type HighlightRefreshWrite = {
  accountId: string;
  tokenVersion: number;
  /** Present only when Google sent a replacement refresh token. */
  refreshTokenCipher: string | null;
};

export type HighlightCachedAccessToken = {
  accessToken: string;
  tokenVersion: number;
  expiresAtMs: number;
};
