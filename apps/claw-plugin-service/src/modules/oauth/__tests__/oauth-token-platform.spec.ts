import { Logger } from '@nestjs/common';

import { OAuthTokenAuthMethod } from '../../../common/enums/oauth-token-auth-method.enum';
import {
  buildEgress,
  okReply,
  RecordingTransport,
} from '../../egress/__tests__/egress-test-doubles';
import { CredentialCryptoManager } from '../../installs/managers/credential-crypto.manager';
import { OAuthTokenClient } from '../clients/oauth-token.client';
import { OAuthTokenManager } from '../managers/oauth-token.manager';
import { type OAuthClientConfig } from '../types/oauth.types';
import { ACCESS, CONFIG, INSTALL_OWNER, MemoryCredentials, REFRESH } from './oauth-fixtures';

const SECRET = 'fixture-client-secret-NOT-REAL-6';
const CONFIDENTIAL: OAuthClientConfig = {
  ...CONFIG,
  clientSecret: SECRET,
  tokenAuthMethod: OAuthTokenAuthMethod.CLIENT_SECRET_POST,
  revocationUrl: 'https://login.vendor.example.com/revoke',
};
const ROTATED = JSON.stringify({
  access_token: 'access-2',
  refresh_token: 'refresh-2',
  expires_in: 3600,
});

function build(config: OAuthClientConfig | null = CONFIDENTIAL, replies = [okReply(ROTATED)]) {
  const credentials = new MemoryCredentials();
  const targets = { load: vi.fn().mockResolvedValue({ slug: 'vendor', usesOAuth: true, config }) };
  const transport = new RecordingTransport(replies);
  const client = new OAuthTokenClient(buildEgress(undefined, transport).egress);
  const tokens = new OAuthTokenManager(
    credentials as never,
    targets as never,
    client,
    new CredentialCryptoManager(),
  );
  return { tokens, transport, credentials };
}

describe('OAuthTokenManager on a platform connection', () => {
  beforeEach(() => {
    vi.stubEnv('JWT_SECRET', 'x'.repeat(32));
    vi.stubEnv('PLUGIN_DATABASE_URL', 'postgresql://localhost:5432/claw_plugin');
    vi.stubEnv('AUTH_SERVICE_URL', 'https://auth-service:4001');
    vi.stubEnv('INTER_SERVICE_AUTH_TOKEN', 'x'.repeat(32));
    vi.stubEnv('PLUGIN_ENCRYPTION_KEY', 'd4'.repeat(32));
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('refreshes with the client secret, once for parallel callers, and keeps the secret out of the stored row', async () => {
    const { tokens, transport, credentials } = build();
    await tokens.store(INSTALL_OWNER, {
      accessToken: ACCESS,
      refreshToken: REFRESH,
      expiresInSeconds: 1,
    });

    const results = await Promise.all([
      tokens.accessToken(INSTALL_OWNER),
      tokens.accessToken(INSTALL_OWNER),
    ]);

    expect(results).toEqual(['access-2', 'access-2']);
    expect(transport.sent).toHaveLength(1);
    expect(new URLSearchParams(transport.sent[0]?.body).get('client_secret')).toBe(SECRET);
    expect(JSON.stringify([...credentials.rows.values()])).not.toContain(SECRET);
  });

  describe('revokeAtProvider', () => {
    it('revokes the refresh token and the access token at the published address', async () => {
      const { tokens, transport } = build(CONFIDENTIAL, [okReply('')]);
      await tokens.store(INSTALL_OWNER, {
        accessToken: ACCESS,
        refreshToken: REFRESH,
        expiresInSeconds: 3600,
      });

      expect(await tokens.revokeAtProvider(INSTALL_OWNER)).toBe(true);

      const sent = transport.sent.map((entry) =>
        Object.fromEntries(new URLSearchParams(entry.body)),
      );
      expect(transport.sent.map((entry) => entry.path)).toEqual(['/revoke', '/revoke']);
      expect(sent[0]).toMatchObject({ token: REFRESH, token_type_hint: 'refresh_token' });
      expect(sent[1]).toMatchObject({ token: ACCESS, token_type_hint: 'access_token' });
    });

    it('does nothing when the provider publishes no revocation address, or nobody is signed in', async () => {
      const unpublished = build({ ...CONFIDENTIAL, revocationUrl: null });
      await unpublished.tokens.store(INSTALL_OWNER, {
        accessToken: ACCESS,
        refreshToken: REFRESH,
        expiresInSeconds: 3600,
      });
      const nobody = build();

      expect(await unpublished.tokens.revokeAtProvider(INSTALL_OWNER)).toBe(false);
      expect(await nobody.tokens.revokeAtProvider(INSTALL_OWNER)).toBe(false);
      expect(unpublished.transport.sent).toHaveLength(0);
      expect(nobody.transport.sent).toHaveLength(0);
    });

    it('never throws and never blocks: an unreachable provider is only false', async () => {
      const { tokens } = build(CONFIDENTIAL, [{ ...okReply(''), status: 503 }]);
      await tokens.store(INSTALL_OWNER, {
        accessToken: ACCESS,
        refreshToken: REFRESH,
        expiresInSeconds: 3600,
      });

      await expect(tokens.revokeAtProvider(INSTALL_OWNER)).resolves.toBe(false);
    });

    it('still reports false, not an error, when the connection cannot be looked up', async () => {
      const { tokens } = build();
      await tokens.store(INSTALL_OWNER, {
        accessToken: ACCESS,
        refreshToken: REFRESH,
        expiresInSeconds: 3600,
      });
      (tokens as unknown as { targets: { load: () => Promise<never> } }).targets.load = () =>
        Promise.reject(new Error('database is down'));

      await expect(tokens.revokeAtProvider(INSTALL_OWNER)).resolves.toBe(false);
    });
  });
});
