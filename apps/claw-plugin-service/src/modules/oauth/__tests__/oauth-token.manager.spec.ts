import { Logger } from '@nestjs/common';

import { OAuthTokenFailureKind } from '../../../common/enums/oauth-token-failure-kind.enum';
import { CredentialCryptoManager } from '../../installs/managers/credential-crypto.manager';
import { OAuthTokenError } from '../errors/oauth-token.error';
import { OAuthTokenManager } from '../managers/oauth-token.manager';
import {
  ACCESS,
  CONFIG,
  INSTALL_OWNER,
  keyOf,
  MemoryCredentials,
  REFRESH,
  SERVER_OWNER,
} from './oauth-fixtures';

const HOUR = 3_600_000;
const FRESH = { accessToken: ACCESS, refreshToken: REFRESH, expiresInSeconds: 3600 };
const EXPIRING = { accessToken: ACCESS, refreshToken: REFRESH, expiresInSeconds: 1 };

function build() {
  const credentials = new MemoryCredentials();
  const targets = {
    load: vi.fn().mockResolvedValue({ slug: 'vendor', usesOAuth: true, config: CONFIG }),
  };
  const client = {
    refresh: vi.fn().mockResolvedValue({
      accessToken: 'access-2',
      refreshToken: 'refresh-2',
      expiresInSeconds: 3600,
    }),
  };
  const crypto = new CredentialCryptoManager();
  const manager = new OAuthTokenManager(
    credentials as never,
    targets as never,
    client as never,
    crypto,
  );
  return { manager, credentials, targets, client, crypto };
}

describe('OAuthTokenManager', () => {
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
    vi.useRealTimers();
  });

  it('stores both tokens sealed, never in clear', async () => {
    const { manager, credentials } = build();

    await manager.store(INSTALL_OWNER, FRESH);

    const stored = await credentials.find(INSTALL_OWNER);
    expect(JSON.stringify(stored)).not.toContain('SENTINEL');
    expect(stored?.refreshCiphertext).not.toBeNull();
    expect(stored?.expiresAt?.getTime()).toBeGreaterThan(Date.now());
  });

  it('hands out a token that is still good without calling the provider', async () => {
    const { manager, client } = build();
    await manager.store(INSTALL_OWNER, FRESH);

    await expect(manager.accessToken(INSTALL_OWNER)).resolves.toBe(ACCESS);
    expect(client.refresh).not.toHaveBeenCalled();
  });

  it('keeps using a token that never expires', async () => {
    const { manager, client } = build();
    await manager.store(SERVER_OWNER, {
      accessToken: ACCESS,
      refreshToken: null,
      expiresInSeconds: null,
    });

    await expect(manager.accessToken(SERVER_OWNER)).resolves.toBe(ACCESS);
    expect(client.refresh).not.toHaveBeenCalled();
  });

  it('answers null when the user never signed in', async () => {
    const { manager } = build();

    await expect(manager.accessToken(INSTALL_OWNER)).resolves.toBeNull();
  });

  it('cannot open a row moved to another user', async () => {
    const { manager, credentials } = build();
    await manager.store(INSTALL_OWNER, FRESH);
    const intruder = { ...INSTALL_OWNER, userId: 'user-2' };
    credentials.rows.set(keyOf(intruder), credentials.rows.get(keyOf(INSTALL_OWNER))!);

    await expect(manager.accessToken(intruder)).resolves.toBeNull();
  });

  it('refreshes an expiring token once, even for parallel calls, and keeps the new pair', async () => {
    const { manager, client } = build();
    await manager.store(INSTALL_OWNER, EXPIRING);

    const results = await Promise.all([
      manager.accessToken(INSTALL_OWNER),
      manager.accessToken(INSTALL_OWNER),
      manager.accessToken(INSTALL_OWNER),
    ]);

    expect(results).toEqual(['access-2', 'access-2', 'access-2']);
    expect(client.refresh).toHaveBeenCalledTimes(1);
    expect(client.refresh).toHaveBeenCalledWith(CONFIG, REFRESH);
    await expect(manager.accessToken(INSTALL_OWNER)).resolves.toBe('access-2');
  });

  it('keeps the old refresh token when the provider does not rotate it', async () => {
    const { manager, client } = build();
    client.refresh.mockResolvedValue({
      accessToken: 'access-2',
      refreshToken: null,
      expiresInSeconds: 1,
    });
    await manager.store(INSTALL_OWNER, EXPIRING);

    await manager.accessToken(INSTALL_OWNER);
    await manager.accessToken(INSTALL_OWNER);

    expect(client.refresh).toHaveBeenNthCalledWith(2, CONFIG, REFRESH);
  });

  it('forgets the credential when the provider rejects the refresh token', async () => {
    const { manager, client, credentials } = build();
    client.refresh.mockRejectedValue(
      new OAuthTokenError(OAuthTokenFailureKind.REJECTED, 'status 400'),
    );
    await manager.store(INSTALL_OWNER, EXPIRING);

    await expect(manager.accessToken(INSTALL_OWNER)).resolves.toBeNull();
    await expect(credentials.find(INSTALL_OWNER)).resolves.toBeNull();
  });

  it('keeps the credential when the provider is only unreachable, and frees the lock', async () => {
    const { manager, client, credentials } = build();
    client.refresh.mockRejectedValueOnce(
      new OAuthTokenError(OAuthTokenFailureKind.UNAVAILABLE, 'status 503'),
    );
    await manager.store(INSTALL_OWNER, EXPIRING);
    vi.useFakeTimers({ now: Date.now() + HOUR });

    await expect(manager.accessToken(INSTALL_OWNER)).resolves.toBeNull();
    await expect(credentials.find(INSTALL_OWNER)).resolves.not.toBeNull();
    await expect(manager.accessToken(INSTALL_OWNER)).resolves.toBe('access-2');
  });

  it('still uses a token that is about to expire when the refresh fails', async () => {
    const { manager, client } = build();
    client.refresh.mockRejectedValue(new OAuthTokenError(OAuthTokenFailureKind.UNAVAILABLE, 'x'));
    await manager.store(INSTALL_OWNER, { ...EXPIRING, expiresInSeconds: 30 });

    await expect(manager.accessToken(INSTALL_OWNER)).resolves.toBe(ACCESS);
  });

  it('answers null for an expired token with nothing to refresh it', async () => {
    const { manager } = build();
    await manager.store(INSTALL_OWNER, { ...EXPIRING, refreshToken: null });
    vi.useFakeTimers({ now: Date.now() + HOUR });

    await expect(manager.accessToken(INSTALL_OWNER)).resolves.toBeNull();
  });

  it('waits for the replica holding the lock instead of refreshing a second time', async () => {
    const { manager, client, credentials, crypto } = build();
    await manager.store(INSTALL_OWNER, EXPIRING);
    const before = (await credentials.find(INSTALL_OWNER))!;
    await credentials.claimRefresh(
      INSTALL_OWNER,
      before.ciphertext,
      new Date(),
      new Date(Date.now() + HOUR),
    );
    setTimeout(() => {
      void credentials.save(INSTALL_OWNER, {
        ...crypto.seal('access-other', INSTALL_OWNER.userId, INSTALL_OWNER.id),
        refreshCiphertext: before.refreshCiphertext,
        expiresAt: new Date(Date.now() + HOUR),
      });
    }, 50);

    await expect(manager.accessToken(INSTALL_OWNER)).resolves.toBe('access-other');
    expect(client.refresh).not.toHaveBeenCalled();
  });
});
