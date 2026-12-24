import { createHash } from 'node:crypto';
import { BadRequestException, ConflictException, Logger, NotFoundException } from '@nestjs/common';

import {
  buildEgress,
  okReply,
  RecordingTransport,
} from '../../egress/__tests__/egress-test-doubles';
import { CredentialCryptoManager } from '../../installs/managers/credential-crypto.manager';
import { OAuthTokenClient } from '../clients/oauth-token.client';
import { OAuthTokenManager } from '../managers/oauth-token.manager';
import { OAuthSignInService } from '../services/oauth-sign-in.service';
import { type OAuthStartResult } from '../types/oauth.types';
import {
  ACCESS,
  CONFIG,
  INSTALL_ID,
  INSTALL_OWNER,
  MemoryCredentials,
  MemoryStates,
  REFRESH,
  SERVER_ID,
  SERVER_OWNER,
} from './oauth-fixtures';

const REDIRECT_URI = 'https://claw.test/api/v1/plugins/oauth/callback';
const EXPIRED = '/plugins?connected=0&reason=expired';

function build(target: unknown = { slug: 'vendor', usesOAuth: true, config: CONFIG }) {
  const credentials = new MemoryCredentials();
  const states = new MemoryStates();
  const targets = { load: vi.fn().mockResolvedValue(target) };
  const transport = new RecordingTransport([
    okReply(JSON.stringify({ access_token: ACCESS, refresh_token: REFRESH, expires_in: 3600 })),
  ]);
  const client = new OAuthTokenClient(buildEgress(undefined, transport).egress);
  const crypto = new CredentialCryptoManager();
  const tokens = new OAuthTokenManager(credentials as never, targets as never, client, crypto);
  const review = { refresh: vi.fn().mockResolvedValue({}) };
  const discovery = { forget: vi.fn().mockResolvedValue(undefined) };
  const service = new OAuthSignInService(
    targets as never,
    states as never,
    tokens,
    client,
    crypto,
    review as never,
    discovery as never,
  );
  return { service, credentials, states, targets, transport, tokens, review, discovery };
}

const stateOf = (started: OAuthStartResult): string =>
  new URL(started.authorizeUrl).searchParams.get('state') ?? '';

const cookieOf = (started: OAuthStartResult): string =>
  `other=1; ${started.cookie.name}=${started.cookie.value}`;

describe('OAuthSignInService', () => {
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
    vi.useRealTimers();
  });

  describe('start', () => {
    it('builds an S256 PKCE authorize URL with our redirect URI', async () => {
      const { service } = build();

      const started = await service.start(INSTALL_OWNER);
      const url = new URL(started.authorizeUrl);

      expect(`${url.origin}${url.pathname}`).toBe(CONFIG.authorizeUrl);
      expect(url.searchParams.get('response_type')).toBe('code');
      expect(url.searchParams.get('client_id')).toBe('client-abc');
      expect(url.searchParams.get('redirect_uri')).toBe(REDIRECT_URI);
      expect(url.searchParams.get('scope')).toBe('read write');
      expect(url.searchParams.get('code_challenge_method')).toBe('S256');
      expect(url.searchParams.get('code_challenge')).toMatch(/^[\w-]{43}$/);
      expect(url.searchParams.get('state')).toMatch(/^[\w-]{43}$/);
      expect(url.searchParams.has('code_verifier')).toBe(false);
    });

    it('stores only a hash of the state, a sealed verifier and a hash of the browser cookie', async () => {
      const { service, states } = build();

      const started = await service.start(INSTALL_OWNER);
      const [row] = [...states.rows.values()];

      expect(row?.stateHash).toBe(createHash('sha256').update(stateOf(started)).digest('hex'));
      expect(JSON.stringify(row)).not.toContain(stateOf(started));
      expect(JSON.stringify(row)).not.toContain(started.cookie.value);
      expect(row?.installId).toBe(INSTALL_ID);
      expect(row?.serverId).toBeNull();
      const lifetime = (row?.expiresAt.getTime() ?? 0) - Date.now();
      expect(lifetime).toBeGreaterThan(9 * 60_000);
      expect(lifetime).toBeLessThanOrEqual(10 * 60_000);
    });

    it('keeps one open sign-in per target', async () => {
      const { service, states } = build();

      await service.start(INSTALL_OWNER);
      await service.start(INSTALL_OWNER);

      expect(states.rows.size).toBe(1);
    });

    it("answers 404 for a target that is not the caller's", async () => {
      const { service, states } = build(null);

      await expect(service.start(INSTALL_OWNER)).rejects.toThrow(NotFoundException);
      expect(states.rows.size).toBe(0);
    });

    it('refuses a target that does not sign in with OAuth', async () => {
      const { service } = build({ slug: 'weather', usesOAuth: false, config: null });

      await expect(service.start(INSTALL_OWNER)).rejects.toThrow(BadRequestException);
    });

    it('refuses an OAuth target that has no client id yet', async () => {
      const { service } = build({ slug: 'vendor', usesOAuth: true, config: null });

      await expect(service.start(INSTALL_OWNER)).rejects.toThrow(ConflictException);
    });

    it('refuses an authorize URL that points inside', async () => {
      const { service } = build({
        slug: 'vendor',
        usesOAuth: true,
        config: { ...CONFIG, authorizeUrl: 'https://localhost/authorize' },
      });

      await expect(service.start(INSTALL_OWNER)).rejects.toThrow(ConflictException);
    });
  });

  describe('complete', () => {
    it('exchanges the code with the matching verifier, seals the tokens and returns to the plugin', async () => {
      const { service, transport, tokens, credentials } = build();
      const started = await service.start(INSTALL_OWNER);

      const outcome = await service.complete(
        { code: 'auth-code', state: stateOf(started) },
        cookieOf(started),
      );

      expect(outcome).toEqual({
        redirectTo: '/plugins/vendor?connected=1',
        clearCookie: started.cookie.name,
      });
      const form = new URLSearchParams(transport.sent[0]?.body);
      expect(
        createHash('sha256')
          .update(form.get('code_verifier') ?? '')
          .digest('base64url'),
      ).toBe(new URL(started.authorizeUrl).searchParams.get('code_challenge'));
      expect(form.get('redirect_uri')).toBe(REDIRECT_URI);
      await expect(tokens.accessToken(INSTALL_OWNER)).resolves.toBe(ACCESS);
      expect(JSON.stringify([...credentials.rows.values()])).not.toContain('SENTINEL');
      expect(JSON.stringify(outcome)).not.toContain('SENTINEL');
    });

    it('reads the tool list after a server sign-in and returns to My servers', async () => {
      const { service, review } = build({ slug: 'mcpabc', usesOAuth: true, config: CONFIG });
      const started = await service.start(SERVER_OWNER);

      const outcome = await service.complete(
        { code: 'c', state: stateOf(started) },
        cookieOf(started),
      );

      expect(outcome.redirectTo).toBe(`/plugins/servers?connected=1&server=${SERVER_ID}`);
      expect(review.refresh).toHaveBeenCalledWith(SERVER_OWNER.userId, SERVER_ID);
    });

    it('keeps the sign-in when reading the tool list fails', async () => {
      const { service, review } = build();
      review.refresh.mockRejectedValue(new Error('server down'));
      const started = await service.start(SERVER_OWNER);

      const outcome = await service.complete(
        { code: 'c', state: stateOf(started) },
        cookieOf(started),
      );

      expect(outcome.redirectTo).toContain('connected=1');
    });

    it('works once: a replayed callback exchanges nothing', async () => {
      const { service, transport } = build();
      const started = await service.start(INSTALL_OWNER);
      const query = { code: 'c', state: stateOf(started) };

      await service.complete(query, cookieOf(started));
      const replay = await service.complete(query, cookieOf(started));

      expect(replay.redirectTo).toBe(EXPIRED);
      expect(transport.sent).toHaveLength(1);
    });

    it.each([
      ['no cookie', undefined],
      ['another browser', 'claw_plugin_oauth_x=y'],
    ])(
      'refuses a callback with %s (a victim cannot be signed into the attacker account)',
      async (_label, cookie) => {
        const { service, transport, states, credentials } = build();
        const started = await service.start(INSTALL_OWNER);

        const outcome = await service.complete({ code: 'c', state: stateOf(started) }, cookie);

        expect(outcome.redirectTo).toBe(EXPIRED);
        expect(transport.sent).toHaveLength(0);
        expect(credentials.rows.size).toBe(0);
        expect(states.rows.size).toBe(1);
      },
    );

    it('refuses a wrong value in the right cookie name', async () => {
      const { service, transport } = build();
      const started = await service.start(INSTALL_OWNER);

      await service.complete(
        { code: 'c', state: stateOf(started) },
        `${started.cookie.name}=forged`,
      );

      expect(transport.sent).toHaveLength(0);
    });

    it('refuses an expired state', async () => {
      const { service, transport } = build();
      const started = await service.start(INSTALL_OWNER);
      vi.useFakeTimers({ now: Date.now() + 11 * 60_000 });

      const outcome = await service.complete(
        { code: 'c', state: stateOf(started) },
        cookieOf(started),
      );

      expect(outcome.redirectTo).toBe(EXPIRED);
      expect(transport.sent).toHaveLength(0);
    });

    it.each([
      ['nothing', {}],
      ['an unknown state', { code: 'c', state: 'nope' }],
      ['repeated parameters', { code: ['a', 'b'], state: ['x', 'y'] }],
      ['a huge state', { code: 'c', state: 'a'.repeat(5000) }],
    ])('sends a callback with %s back to the catalog', async (_label, query) => {
      const { service, transport } = build();

      const outcome = await service.complete(query, undefined);

      expect(outcome.redirectTo).toBe(EXPIRED);
      expect(transport.sent).toHaveLength(0);
    });

    it('reports a refusal at the provider without exchanging anything', async () => {
      const { service, transport, states } = build();
      const started = await service.start(INSTALL_OWNER);

      const outcome = await service.complete(
        { error: 'access_denied', state: stateOf(started) },
        cookieOf(started),
      );

      expect(outcome.redirectTo).toBe('/plugins/vendor?connected=0&reason=denied');
      expect(transport.sent).toHaveLength(0);
      expect(states.rows.size).toBe(0);
    });

    it('reports a failed exchange and stores nothing', async () => {
      const { service, credentials, transport } = build();
      const started = await service.start(INSTALL_OWNER);
      transport.send = vi.fn().mockRejectedValue(new Error('boom'));

      const outcome = await service.complete(
        { code: 'c', state: stateOf(started) },
        cookieOf(started),
      );

      expect(outcome.redirectTo).toBe('/plugins/vendor?connected=0&reason=failed');
      expect(credentials.rows.size).toBe(0);
    });

    it('stores nothing when the install was removed while the user was signing in', async () => {
      const { service, targets, transport } = build();
      const started = await service.start(INSTALL_OWNER);
      targets.load.mockResolvedValue(null);

      const outcome = await service.complete(
        { code: 'c', state: stateOf(started) },
        cookieOf(started),
      );

      expect(outcome.redirectTo).toBe(EXPIRED);
      expect(transport.sent).toHaveLength(0);
    });
  });
});
