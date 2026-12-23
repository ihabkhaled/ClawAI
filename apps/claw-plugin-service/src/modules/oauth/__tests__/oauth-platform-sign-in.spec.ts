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
import { OAuthSignInService } from '../services/oauth-sign-in.service';
import { type OAuthClientConfig, type OAuthStartResult } from '../types/oauth.types';
import {
  ACCESS,
  CONFIG,
  INSTALL_ID,
  INSTALL_OWNER,
  MemoryCredentials,
  MemoryStates,
  REFRESH,
  SERVER_OWNER,
} from './oauth-fixtures';

const SECRET = 'fixture-client-secret-NOT-REAL-5';
const ISSUER = 'https://login.vendor.example.com';
const REQUEST_ID = '5b0f6a58-1d5c-4f5e-9d3f-0a1b2c3d4e5f';
const TOKENS = JSON.stringify({ access_token: ACCESS, refresh_token: REFRESH, expires_in: 3600 });

const CONFIDENTIAL: OAuthClientConfig = {
  ...CONFIG,
  clientSecret: SECRET,
  tokenAuthMethod: OAuthTokenAuthMethod.CLIENT_SECRET_POST,
  issuer: ISSUER,
  resource: 'https://mcp.vendor.example.com/mcp',
};

function build(config: OAuthClientConfig = CONFIDENTIAL, replies = [okReply(TOKENS)]) {
  const credentials = new MemoryCredentials();
  const states = new MemoryStates();
  const target = { slug: 'vendor', usesOAuth: true, config };
  const targets = { load: vi.fn().mockResolvedValue(target) };
  const transport = new RecordingTransport(replies);
  const client = new OAuthTokenClient(buildEgress(undefined, transport).egress);
  const crypto = new CredentialCryptoManager();
  const tokens = new OAuthTokenManager(credentials as never, targets as never, client, crypto);
  const discovery = { forget: vi.fn().mockResolvedValue(undefined) };
  const listener = { onSignInFinished: vi.fn().mockResolvedValue(undefined) };
  const service = new OAuthSignInService(
    targets as never,
    states as never,
    tokens,
    client,
    crypto,
    { refresh: vi.fn().mockResolvedValue({}) } as never,
    discovery as never,
    listener,
  );
  return { service, credentials, states, transport, discovery, listener, tokens, targets };
}

const stateOf = (started: OAuthStartResult): string =>
  new URL(started.authorizeUrl).searchParams.get('state') ?? '';
const cookieOf = (started: OAuthStartResult): string =>
  `${started.cookie.name}=${started.cookie.value}`;

describe('OAuthSignInService on a platform sign-in', () => {
  let logged: string[];

  beforeEach(() => {
    vi.stubEnv('JWT_SECRET', 'x'.repeat(32));
    vi.stubEnv('PLUGIN_DATABASE_URL', 'postgresql://localhost:5432/claw_plugin');
    vi.stubEnv('AUTH_SERVICE_URL', 'https://auth-service:4001');
    vi.stubEnv('INTER_SERVICE_AUTH_TOKEN', 'x'.repeat(32));
    vi.stubEnv('PLUGIN_ENCRYPTION_KEY', 'd4'.repeat(32));
    vi.stubEnv('CLAW_HOSTNAME', 'claw.test');
    vi.resetModules();
    logged = [];
    const collect = (message: unknown): void => void logged.push(String(message));
    vi.spyOn(Logger.prototype, 'log').mockImplementation(collect);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(collect);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(collect);
    vi.spyOn(Logger.prototype, 'debug').mockImplementation(collect);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  describe('start', () => {
    it('remembers the connect request and the issuer in the state, and sends the resource to the provider', async () => {
      const { service, states } = build();

      const started = await service.start(INSTALL_OWNER, { connectRequestId: REQUEST_ID });

      const [row] = [...states.rows.values()];
      expect(row).toMatchObject({ connectRequestId: REQUEST_ID, issuer: ISSUER });
      expect(new URL(started.authorizeUrl).searchParams.get('resource')).toBe(
        CONFIDENTIAL.resource,
      );
      expect(started.authorizeUrl).not.toContain(SECRET);
    });

    it('starts as before without a connect request', async () => {
      const { service, states } = build(CONFIG);

      await service.start(INSTALL_OWNER);

      expect([...states.rows.values()][0]).toMatchObject({ connectRequestId: null, issuer: null });
    });
  });

  describe('complete', () => {
    async function signedIn(options: { connectRequestId?: string } = {}) {
      const rig = build();
      const started = await rig.service.start(INSTALL_OWNER, options);
      return { ...rig, started };
    }

    it('sends the secret to the token endpoint, seals the tokens and keeps the secret out of every row and log', async () => {
      const { service, started, transport, credentials, states } = await signedIn();

      await service.complete({ state: stateOf(started), code: 'c' }, cookieOf(started));

      expect(new URLSearchParams(transport.sent[0]?.body).get('client_secret')).toBe(SECRET);
      const everything =
        JSON.stringify([...credentials.rows.values(), ...states.rows.values()]) + logged.join(' ');
      expect(everything).not.toContain(SECRET);
      expect(everything).not.toContain(ACCESS);
    });

    it('finishes the connect request and lands on the page the tab can close', async () => {
      const { service, started, listener } = await signedIn({ connectRequestId: REQUEST_ID });

      const outcome = await service.complete(
        { state: stateOf(started), code: 'c' },
        cookieOf(started),
      );

      expect(outcome.redirectTo).toBe('/plugins/connected?slug=vendor&connected=1');
      expect(listener.onSignInFinished).toHaveBeenCalledWith({
        connectRequestId: REQUEST_ID,
        userId: INSTALL_OWNER.userId,
        slug: 'vendor',
        installId: INSTALL_ID,
        serverId: null,
        outcome: 'CONNECTED',
      });
    });

    it('does not call the port for a sign-in that did not start from a connect request', async () => {
      const { service, started, listener } = await signedIn();

      const outcome = await service.complete(
        { state: stateOf(started), code: 'c' },
        cookieOf(started),
      );

      expect(outcome.redirectTo).toBe('/plugins/vendor?connected=1');
      expect(listener.onSignInFinished).not.toHaveBeenCalled();
    });

    it('a provider error that is not the user saying no (a server error) is a failure, not "denied" (kg item 4)', async () => {
      const broken = await signedIn({ connectRequestId: REQUEST_ID });
      await broken.service.complete(
        { state: stateOf(broken.started), error: 'server_error' },
        cookieOf(broken.started),
      );

      expect(broken.listener.onSignInFinished).toHaveBeenCalledWith(
        expect.objectContaining({ outcome: 'FAILED' }),
      );
    });

    it('tells the connect request when the user said no at the provider, and when the exchange fails', async () => {
      const denied = await signedIn({ connectRequestId: REQUEST_ID });
      const deniedOutcome = await denied.service.complete(
        { state: stateOf(denied.started), error: 'access_denied' },
        cookieOf(denied.started),
      );
      const failing = build(CONFIDENTIAL, [{ ...okReply('{}'), status: 400 }]);
      const started = await failing.service.start(INSTALL_OWNER, { connectRequestId: REQUEST_ID });
      const failedOutcome = await failing.service.complete(
        { state: stateOf(started), code: 'c' },
        cookieOf(started),
      );

      expect(deniedOutcome.redirectTo).toBe(
        '/plugins/connected?slug=vendor&connected=0&reason=denied',
      );
      expect(denied.listener.onSignInFinished).toHaveBeenCalledWith(
        expect.objectContaining({ outcome: 'DENIED' }),
      );
      expect(failedOutcome.redirectTo).toBe(
        '/plugins/connected?slug=vendor&connected=0&reason=failed',
      );
      expect(failing.listener.onSignInFinished).toHaveBeenCalledWith(
        expect.objectContaining({ outcome: 'FAILED' }),
      );
      expect(failing.credentials.rows.size).toBe(0);
    });

    it('still redirects when the port throws', async () => {
      const { service, started, listener } = await signedIn({ connectRequestId: REQUEST_ID });
      listener.onSignInFinished.mockRejectedValue(new Error('connect-requests is down'));

      const outcome = await service.complete(
        { state: stateOf(started), code: 'c' },
        cookieOf(started),
      );

      expect(outcome.redirectTo).toBe('/plugins/connected?slug=vendor&connected=1');
    });

    it('refuses a callback from another issuer (mix-up), exchanging nothing', async () => {
      const { service, started, transport, credentials, listener } = await signedIn({
        connectRequestId: REQUEST_ID,
      });

      const outcome = await service.complete(
        { state: stateOf(started), code: 'c', iss: 'https://evil.example.org' },
        cookieOf(started),
      );

      expect(outcome.redirectTo).toContain('connected=0&reason=failed');
      expect(transport.sent).toHaveLength(0);
      expect(credentials.rows.size).toBe(0);
      expect(listener.onSignInFinished).toHaveBeenCalledWith(
        expect.objectContaining({ outcome: 'FAILED' }),
      );
    });

    it('accepts the right issuer, with or without a trailing slash, and a provider that sends none', async () => {
      for (const iss of [ISSUER, `${ISSUER}/`, undefined]) {
        const { service, started, credentials } = await signedIn();

        const outcome = await service.complete(
          { state: stateOf(started), code: 'c', iss },
          cookieOf(started),
        );

        expect(outcome.redirectTo, String(iss)).toContain('connected=1');
        expect(credentials.rows.size).toBe(1);
      }
    });

    it('refuses a state presented from another browser, and keeps the state usable by the right one', async () => {
      const { service, started, transport, listener } = await signedIn({
        connectRequestId: REQUEST_ID,
      });
      const thief = `${started.cookie.name}=another-browser-value`;

      const stolen = await service.complete({ state: stateOf(started), code: 'c' }, thief);
      const none = await service.complete({ state: stateOf(started), code: 'c' }, undefined);

      expect(stolen.redirectTo).toBe('/plugins?connected=0&reason=expired');
      expect(none.redirectTo).toBe('/plugins?connected=0&reason=expired');
      expect(transport.sent).toHaveLength(0);
      expect(listener.onSignInFinished).not.toHaveBeenCalled();
      const real = await service.complete(
        { state: stateOf(started), code: 'c' },
        cookieOf(started),
      );
      expect(real.redirectTo).toContain('connected=1');
    });

    it("refuses a swapped state: another sign-in's state never connects this account", async () => {
      const rig = build();
      const first = await rig.service.start(INSTALL_OWNER);
      const second = await rig.service.start(SERVER_OWNER);

      const outcome = await rig.service.complete(
        { state: stateOf(second), code: 'c' },
        cookieOf(first),
      );

      expect(outcome.redirectTo).toBe('/plugins?connected=0&reason=expired');
      expect(rig.transport.sent).toHaveLength(0);
      expect(rig.credentials.rows.size).toBe(0);
    });

    it('forgets the registered client when the provider says it does not know it', async () => {
      const failing = build(CONFIDENTIAL, [
        { ...okReply('{"error":"invalid_client"}'), status: 401 },
      ]);
      const started = await failing.service.start(INSTALL_OWNER);

      await failing.service.complete({ state: stateOf(started), code: 'c' }, cookieOf(started));

      expect(failing.discovery.forget).toHaveBeenCalledWith(CONFIDENTIAL.resource);
    });

    it('does not forget anything for a sign-in that is not a discovered one', async () => {
      const failing = build({ ...CONFIDENTIAL, resource: undefined } as never, [
        { ...okReply('{"error":"invalid_client"}'), status: 401 },
      ]);
      const started = await failing.service.start(INSTALL_OWNER);

      await failing.service.complete({ state: stateOf(started), code: 'c' }, cookieOf(started));

      expect(failing.discovery.forget).not.toHaveBeenCalled();
    });

    it('stays connected when the provider gives no refresh token, until the access token runs out', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const none = JSON.stringify({ access_token: ACCESS, expires_in: 3600 });
      const rig = build(CONFIDENTIAL, [okReply(none)]);
      const started = await rig.service.start(INSTALL_OWNER);

      const outcome = await rig.service.complete(
        { state: stateOf(started), code: 'c' },
        cookieOf(started),
      );

      expect(outcome.redirectTo).toBe('/plugins/vendor?connected=1');
      expect(await rig.tokens.accessToken(INSTALL_OWNER)).toBe(ACCESS);
      vi.setSystemTime(Date.now() + 2 * 3_600_000);
      expect(await rig.tokens.accessToken(INSTALL_OWNER)).toBeNull();
      expect(rig.transport.sent).toHaveLength(1);
    });
  });
});
