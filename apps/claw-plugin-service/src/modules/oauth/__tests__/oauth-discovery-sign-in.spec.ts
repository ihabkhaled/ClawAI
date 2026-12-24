import { Logger } from '@nestjs/common';

import { AuthKind } from '../../../common/enums/auth-kind.enum';
import { CredentialCryptoManager } from '../../installs/managers/credential-crypto.manager';
import { OAuthDiscoveryClient } from '../clients/oauth-discovery.client';
import { OAuthTokenClient } from '../clients/oauth-token.client';
import { OAuthDiscoveryManager } from '../managers/oauth-discovery.manager';
import { OAuthTargetManager } from '../managers/oauth-target.manager';
import { OAuthTokenManager } from '../managers/oauth-token.manager';
import { OAuthSignInService } from '../services/oauth-sign-in.service';
import {
  buildWeb,
  happyWeb,
  ISSUER,
  json,
  MemoryDiscovery,
  SERVER,
} from './oauth-discovery.fixtures';
import { MemoryCredentials, MemoryStates, SERVER_ID, SERVER_OWNER } from './oauth-fixtures';

const TOKEN_URL = `POST ${ISSUER}/token`;
const REVOKE_URL = `POST ${ISSUER}/revoke`;

/** An own server with only an address, signed in to through the real discovery, sign-in and token classes. */
function build() {
  const web = happyWeb();
  web.set(
    TOKEN_URL,
    json({
      access_token: 'access-from-provider',
      refresh_token: 'refresh-from-provider',
      expires_in: 3600,
    }),
  );
  web.set(REVOKE_URL, json({}));
  const { transport, egress } = buildWeb(web);
  const crypto = new CredentialCryptoManager();
  const discovery = new OAuthDiscoveryManager(
    new OAuthDiscoveryClient(egress),
    new MemoryDiscovery() as never,
    crypto,
    { loadOAuthDiscovery: vi.fn().mockResolvedValue({ timeoutMs: 5000, cacheHours: 24 }) } as never,
    { evaluate: vi.fn().mockResolvedValue({ allowed: true }) } as never,
  );
  const repository = {
    findInstall: vi.fn().mockResolvedValue(null),
    findServer: vi.fn().mockImplementation((userId: string, id: string) =>
      Promise.resolve(
        userId === SERVER_OWNER.userId && id === SERVER_ID
          ? {
              slug: 'mcpabc12345',
              url: SERVER,
              authKind: AuthKind.OAUTH2_PKCE,
              oauthConfig: { discover: true, scopes: [] },
            }
          : null,
      ),
    ),
  };
  const targets = new OAuthTargetManager(
    repository as never,
    { forSlug: vi.fn() } as never,
    discovery,
  );
  const credentials = new MemoryCredentials();
  const client = new OAuthTokenClient(egress);
  const tokens = new OAuthTokenManager(credentials as never, targets, client, crypto);
  const service = new OAuthSignInService(
    targets,
    new MemoryStates() as never,
    tokens,
    client,
    crypto,
    { refresh: vi.fn().mockResolvedValue({}) } as never,
    discovery,
  );
  return { service, tokens, transport, credentials, targets };
}

describe('sign-in to an own server that has only an address', () => {
  beforeEach(() => {
    vi.stubEnv('JWT_SECRET', 'x'.repeat(32));
    vi.stubEnv('PLUGIN_DATABASE_URL', 'postgresql://localhost:5432/claw_plugin');
    vi.stubEnv('AUTH_SERVICE_URL', 'https://auth-service:4001');
    vi.stubEnv('INTER_SERVICE_AUTH_TOKEN', 'x'.repeat(32));
    vi.stubEnv('PLUGIN_ENCRYPTION_KEY', 'd4'.repeat(32));
    vi.stubEnv('CLAW_HOSTNAME', 'claw.test');
    vi.resetModules();
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('discovers, registers, signs in with the resource, stores sealed tokens and revokes on disconnect', async () => {
    const { service, tokens, transport, credentials } = build();

    const started = await service.start(SERVER_OWNER);
    const url = new URL(started.authorizeUrl);
    expect(`${url.origin}${url.pathname}`).toBe(`${ISSUER}/authorize`);
    expect(url.searchParams.get('client_id')).toBe('dcr-client-1');
    expect(url.searchParams.get('resource')).toBe(SERVER);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');

    const cookie = `${started.cookie.name}=${started.cookie.value}`;
    const outcome = await service.complete(
      { state: url.searchParams.get('state'), code: 'the-code', iss: ISSUER },
      cookie,
    );

    expect(outcome.redirectTo).toContain('connected=1');
    const exchange = new URLSearchParams(transport.bodies[transport.seen.indexOf(TOKEN_URL)]);
    expect(exchange.get('client_id')).toBe('dcr-client-1');
    expect(exchange.get('resource')).toBe(SERVER);
    expect(exchange.get('client_secret')).toBeNull();
    expect(JSON.stringify([...credentials.rows.values()])).not.toContain('access-from-provider');
    expect(await tokens.accessToken(SERVER_OWNER)).toBe('access-from-provider');

    expect(await tokens.revokeAtProvider(SERVER_OWNER)).toBe(true);
    expect(transport.count(REVOKE_URL)).toBe(2);
  });

  it('refuses the callback when the server now points at another issuer than the one the user was sent to', async () => {
    const { service, transport, targets } = build();
    const started = await service.start(SERVER_OWNER);
    const url = new URL(started.authorizeUrl);
    const cookie = `${started.cookie.name}=${started.cookie.value}`;

    // Discovery changed between the start and the callback: the settings now name another issuer.
    const load = targets.load.bind(targets);
    vi.spyOn(targets, 'load').mockImplementation(async (owner) => {
      const target = await load(owner);
      return target?.config
        ? { ...target, config: { ...target.config, issuer: 'https://other-issuer.example.net' } }
        : target;
    });

    // The answer carries no `iss`, so only the stored issuer can catch this.
    const outcome = await service.complete(
      { state: url.searchParams.get('state'), code: 'the-code' },
      cookie,
    );

    expect(outcome.redirectTo).toContain('connected=0');
    expect(transport.seen).not.toContain(TOKEN_URL);
  });

  it("answers 404 for another user's server (nothing is discovered for it)", async () => {
    const { service } = build();

    await expect(service.start({ ...SERVER_OWNER, userId: 'user-2' })).rejects.toMatchObject({
      status: 404,
    });
  });
});
