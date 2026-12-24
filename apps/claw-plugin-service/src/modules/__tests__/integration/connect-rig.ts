import { type Mock, vi } from 'vitest';

import { OAuthTokenAuthMethod } from '../../../common/enums/oauth-token-auth-method.enum';
import { CredentialCryptoManager } from '../../installs/managers/credential-crypto.manager';
import { OAuthTokenClient } from '../../oauth/clients/oauth-token.client';
import { OAuthTokenManager } from '../../oauth/managers/oauth-token.manager';
import { OAuthSignInService } from '../../oauth/services/oauth-sign-in.service';
import {
  type OAuthCallbackOutcome,
  type OAuthClientConfig,
  type OAuthOwner,
  type OAuthStartResult,
} from '../../oauth/types/oauth.types';
import { MemoryCredentials, MemoryStates } from '../../oauth/__tests__/oauth-fixtures';
import { type FakeClient, type ProofWorld } from '../proof-kit';

export type Rig = {
  service: OAuthSignInService;
  tokens: OAuthTokenManager;
  credentials: MemoryCredentials;
  states: MemoryStates;
  targets: { load: Mock };
  config: OAuthClientConfig;
  review: { refresh: Mock };
  publicClient: FakeClient;
  client: OAuthTokenClient;
  crypto: CredentialCryptoManager;
};

export type RigClientKind = 'public' | 'client_secret_post' | 'client_secret_basic';

const tokenMethodOf = (kind: Exclude<RigClientKind, 'public'>): OAuthTokenAuthMethod =>
  kind === 'client_secret_basic'
    ? OAuthTokenAuthMethod.CLIENT_SECRET_BASIC
    : OAuthTokenAuthMethod.CLIENT_SECRET_POST;

/**
 * `kind` picks the app the admin registered at the fake vendor: a public client (PKCE only) or a
 * confidential one whose secret is typed once into the admin form and sent the way the vendor wants.
 */
export function buildConnectRig(
  world: ProofWorld,
  overrides: Partial<OAuthClientConfig> = {},
  kind: RigClientKind = 'public',
): Rig {
  const publicClient = world.provider.provisionClient({
    authMethod: kind === 'public' ? 'none' : kind,
    redirectUris: ['https://claw.test/api/v1/plugins/oauth/callback'],
  });
  const config: OAuthClientConfig = {
    authorizeUrl: `${world.provider.issuer}/authorize`,
    tokenUrl: `${world.provider.issuer}/token`,
    clientId: publicClient.clientId,
    scopes: ['read', 'write'],
    ...(kind === 'public'
      ? {}
      : { clientSecret: publicClient.clientSecret, tokenAuthMethod: tokenMethodOf(kind) }),
    ...overrides,
  };
  const credentials = new MemoryCredentials();
  const states = new MemoryStates();
  const targets = {
    load: vi.fn().mockResolvedValue({ slug: 'fake-vendor', usesOAuth: true, config }),
  };
  const client = new OAuthTokenClient(world.egress);
  const crypto = new CredentialCryptoManager();
  const tokens = new OAuthTokenManager(credentials as never, targets as never, client, crypto);
  const review = { refresh: vi.fn().mockResolvedValue({}) };
  const service = new OAuthSignInService(
    targets as never,
    states as never,
    tokens,
    client,
    crypto,
    review as never,
  );
  return {
    service,
    tokens,
    credentials,
    states,
    targets,
    config,
    review,
    publicClient,
    client,
    crypto,
  };
}

export type BrowserSignInResult = {
  started: OAuthStartResult;
  answer: { redirectTo: string; code: string | null };
  query: Record<string, string>;
  cookie: string;
  outcome: OAuthCallbackOutcome;
};

/** The user's browser: start, say yes or no at the provider, come back to our callback. */
export async function browserSignIn(
  world: ProofWorld,
  rig: Rig,
  owner: OAuthOwner,
  options: { decision?: 'approve' | 'deny'; account?: string } = {},
): Promise<BrowserSignInResult> {
  const started = await rig.service.start(owner);
  const answer = world.provider.authorize(
    started.authorizeUrl,
    options.decision ?? 'approve',
    options.account ?? `provider-account-of-${owner.userId}`,
  );
  const query = Object.fromEntries(new URL(answer.redirectTo).searchParams);
  const cookie = `${started.cookie.name}=${started.cookie.value}`;
  const outcome = await rig.service.complete(query, cookie);
  return { started, answer, query, cookie, outcome };
}
