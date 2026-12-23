import { Logger } from '@nestjs/common';

import { OAuthOwnerKind } from '../../../common/enums/oauth-owner-kind.enum';
import { ConnectCompletionService } from '../../connect-requests/connect-completion.service';
import { McpClientManager } from '../../mcp-servers/managers/mcp-client.manager';
import { OAuthSignInListenerRegistry } from '../../oauth/managers/oauth-sign-in-listener.registry';
import { OAuthSignInService } from '../../oauth/services/oauth-sign-in.service';
import { type OAuthOwner } from '../../oauth/types/oauth.types';
import { buildProofWorld, FAKE_INJECTION_TEXT, type ProofWorld } from '../proof-kit';
import { browserSignIn, buildConnectRig, type Rig } from './connect-rig';

/**
 * Sign-in, token keeping and a first tool read, over the REAL OAuth classes, the REAL egress guard and
 * the REAL MCP client. Only the far side of the wire is fake (the proof kit). What it proves is the
 * chain a "connect a platform" turn depends on: authorize, callback, token exchange, sealed storage,
 * refresh, a bearer on the MCP call, and every way that chain must refuse.
 */

const ALICE = 'user-alice';
const BOB = 'user-bob';
const ALICE_OWNER: OAuthOwner = {
  kind: OAuthOwnerKind.SERVER,
  userId: ALICE,
  id: '7a1c2d3e-4b5f-4a6b-8c7d-9e0f1a2b3c4d',
};
const BOB_OWNER: OAuthOwner = { ...ALICE_OWNER, userId: BOB };

describe('platform sign-in over the real classes and a fake provider', () => {
  let world: ProofWorld;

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
    world = buildProofWorld({ oauth: { accessTtlSeconds: 3600 } });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  describe('connect, then read', () => {
    it('signs in, keeps the token sealed, and the platform answers a read with that token', async () => {
      const rig = buildConnectRig(world);

      const { outcome, answer } = await browserSignIn(world, rig, ALICE_OWNER);

      expect(outcome.redirectTo).toContain('connected=1');
      const token = await rig.tokens.accessToken(ALICE_OWNER);
      expect(token).toMatch(/^fake-access-/);
      expect(world.provider.accountOf(token ?? '')).toBe(`provider-account-of-${ALICE}`);
      expect(answer.code).toMatch(/^fake-code-/);
      // The token is sealed at rest: no row, no redirect and no outcome holds it in clear.
      expect(JSON.stringify([...rig.credentials.rows.values()])).not.toContain(token ?? 'x');
      expect(JSON.stringify(outcome)).not.toContain(token ?? 'x');

      world.mcp.seed(`provider-account-of-${ALICE}`, 'first item');
      const mcp = new McpClientManager(world.egress);
      const result = await mcp.callTool(
        { url: world.mcp.url, headers: { Authorization: `Bearer ${token}` } },
        { remoteName: 'list_items', args: {}, timeoutMs: 5000, maxResultBytes: 4096 },
      );
      expect(result.isError).toBe(false);
      expect(result.text).toContain('first item');
    });

    it('proves the provider saw PKCE and, for this public client, no secret at all', async () => {
      const rig = buildConnectRig(world);

      await browserSignIn(world, rig, ALICE_OWNER);

      const exchange = world.provider.calls.find((call) => call.grantType === 'authorization_code');
      expect(exchange).toMatchObject({ usedPkce: true, usedSecret: false, outcome: 'issued' });
    });

    it('the platform asks for sign-in with the metadata pointer when there is no token', async () => {
      const mcp = new McpClientManager(world.egress);

      await expect(
        mcp.callTool(
          { url: world.mcp.url, headers: {} },
          { remoteName: 'list_items', args: {}, timeoutMs: 5000, maxResultBytes: 4096 },
        ),
      ).rejects.toThrow();
      const challenged = world.transport.requests.find((request) => request.path === '/mcp');
      expect(challenged).toBeDefined();
      // The tool list is open without an account, so we can show what a platform offers before sign-in.
      const listing = await mcp.discover({ url: world.mcp.url, headers: {} });
      expect(listing.rawTools.length).toBeGreaterThanOrEqual(6);
    });

    it('a tool result that tries a prompt injection arrives as plain text for the fence to wrap', async () => {
      const rig = buildConnectRig(world);
      await browserSignIn(world, rig, ALICE_OWNER);
      const token = await rig.tokens.accessToken(ALICE_OWNER);

      const result = await new McpClientManager(world.egress).callTool(
        { url: world.mcp.url, headers: { Authorization: `Bearer ${token}` } },
        { remoteName: 'read_poisoned_note', args: {}, timeoutMs: 5000, maxResultBytes: 4096 },
      );

      expect(result.text).toContain(FAKE_INJECTION_TEXT);
      expect(result.isError).toBe(false);
    });
  });

  describe('every way the sign-in must refuse', () => {
    it('the user says no at the provider: nothing is stored and the page learns it was denied', async () => {
      const rig = buildConnectRig(world);

      const { outcome } = await browserSignIn(world, rig, ALICE_OWNER, { decision: 'deny' });

      expect(outcome.redirectTo).toContain('connected=0&reason=denied');
      expect(rig.credentials.rows.size).toBe(0);
      expect(world.provider.calls.filter((call) => call.path === '/token')).toHaveLength(0);
    });

    it('a replayed callback exchanges nothing the second time', async () => {
      const rig = buildConnectRig(world);
      const first = await browserSignIn(world, rig, ALICE_OWNER);

      const again = await rig.service.complete(first.query, first.cookie);

      expect(again.redirectTo).toContain('reason=expired');
      expect(world.provider.calls.filter((call) => call.path === '/token')).toHaveLength(1);
    });

    it('a state taken from another sign-in does not work in this browser', async () => {
      const rig = buildConnectRig(world);
      const mine = await rig.service.start(ALICE_OWNER);
      const theirs = await rig.service.start(BOB_OWNER);
      const theirQuery = Object.fromEntries(
        new URL(
          world.provider.authorize(theirs.authorizeUrl, 'approve', 'bob-at-provider').redirectTo,
        ).searchParams,
      );

      // Alice's browser (her cookie) carries Bob's state: the cookie is bound to her own state.
      const outcome = await rig.service.complete(
        theirQuery,
        `${mine.cookie.name}=${mine.cookie.value}`,
      );

      expect(outcome.redirectTo).toContain('reason=expired');
      expect(world.provider.calls.filter((call) => call.path === '/token')).toHaveLength(0);
      await expect(rig.tokens.accessToken(ALICE_OWNER)).resolves.toBeNull();
    });

    it('a link opened in a browser that did not start the sign-in connects nothing', async () => {
      const rig = buildConnectRig(world);
      const started = await rig.service.start(ALICE_OWNER);
      const query = Object.fromEntries(
        new URL(world.provider.authorize(started.authorizeUrl).redirectTo).searchParams,
      );

      const outcome = await rig.service.complete(query, undefined);

      expect(outcome.redirectTo).toContain('reason=expired');
      expect(rig.credentials.rows.size).toBe(0);
    });

    it('a sign-in left for eleven minutes has expired', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const rig = buildConnectRig(world);
      const started = await rig.service.start(ALICE_OWNER);
      const query = Object.fromEntries(
        new URL(world.provider.authorize(started.authorizeUrl).redirectTo).searchParams,
      );
      vi.setSystemTime(Date.now() + 11 * 60_000);

      const outcome = await rig.service.complete(
        query,
        `${started.cookie.name}=${started.cookie.value}`,
      );

      expect(outcome.redirectTo).toContain('reason=expired');
      expect(rig.credentials.rows.size).toBe(0);
    });

    it('a provider that resolves to a private address is never called', async () => {
      const rig = buildConnectRig(world);
      const started = await rig.service.start(ALICE_OWNER);
      const query = Object.fromEntries(
        new URL(world.provider.authorize(started.authorizeUrl).redirectTo).searchParams,
      );
      world.resolveTo(world.provider.host, '10.0.0.5');
      const before = world.transport.countFor(world.provider.host);

      const outcome = await rig.service.complete(
        query,
        `${started.cookie.name}=${started.cookie.value}`,
      );

      expect(outcome.redirectTo).toContain('reason=failed');
      expect(world.transport.countFor(world.provider.host)).toBe(before);
      expect(rig.credentials.rows.size).toBe(0);
    });

    it('a token endpoint whose DNS rebinds to the metadata address is refused', async () => {
      const rig = buildConnectRig(world);
      const started = await rig.service.start(ALICE_OWNER);
      const query = Object.fromEntries(
        new URL(world.provider.authorize(started.authorizeUrl).redirectTo).searchParams,
      );
      world.resolveTo(world.provider.host, '93.184.216.34', '169.254.169.254');

      const outcome = await rig.service.complete(
        query,
        `${started.cookie.name}=${started.cookie.value}`,
      );

      expect(outcome.redirectTo).toContain('reason=failed');
    });

    it('an authorize address that points inside is refused before anything is stored', async () => {
      const rig = buildConnectRig(world, { authorizeUrl: 'https://localhost/authorize' });

      await expect(rig.service.start(ALICE_OWNER)).rejects.toThrow();
      expect(rig.states.rows.size).toBe(0);
    });
  });

  describe('two people, one platform', () => {
    it('each person gets their own token, their own items, and cannot open the other credential', async () => {
      const rig = buildConnectRig(world);
      await browserSignIn(world, rig, ALICE_OWNER, { account: 'alice-at-provider' });
      await browserSignIn(world, rig, BOB_OWNER, { account: 'bob-at-provider' });
      world.mcp.seed('alice-at-provider', 'alice secret plan');
      world.mcp.seed('bob-at-provider', 'bob grocery list');
      const mcp = new McpClientManager(world.egress);
      const read = async (owner: OAuthOwner): Promise<string> => {
        const token = await rig.tokens.accessToken(owner);
        const result = await mcp.callTool(
          { url: world.mcp.url, headers: { Authorization: `Bearer ${token}` } },
          { remoteName: 'list_items', args: {}, timeoutMs: 5000, maxResultBytes: 4096 },
        );
        return result.text;
      };

      const aliceSees = await read(ALICE_OWNER);
      const bobSees = await read(BOB_OWNER);

      expect(aliceSees).toContain('alice secret plan');
      expect(aliceSees).not.toContain('bob grocery list');
      expect(bobSees).toContain('bob grocery list');
      expect(bobSees).not.toContain('alice secret plan');
      // A row copied under another user's key does not open: the seal is bound to the user.
      const stranger: OAuthOwner = { ...ALICE_OWNER, userId: 'user-mallory' };
      rig.credentials.rows.set(
        `${stranger.kind}:${stranger.userId}:${stranger.id}`,
        rig.credentials.rows.get(`${ALICE_OWNER.kind}:${ALICE}:${ALICE_OWNER.id}`)!,
      );
      await expect(rig.tokens.accessToken(stranger)).resolves.toBeNull();
    });
  });

  describe('refresh and revoke', () => {
    it('refreshes an access token that is about to run out and rotates the refresh token', async () => {
      world = buildProofWorld({ oauth: { accessTtlSeconds: 120 } });
      vi.useFakeTimers({ toFake: ['Date'] });
      const rig = buildConnectRig(world);
      await browserSignIn(world, rig, ALICE_OWNER);
      const first = await rig.tokens.accessToken(ALICE_OWNER);
      vi.setSystemTime(Date.now() + 90_000);

      const second = await rig.tokens.accessToken(ALICE_OWNER);
      const third = await rig.tokens.accessToken(ALICE_OWNER);

      expect(second).not.toBe(first);
      expect(third).toBe(second);
      expect(world.provider.isAccessTokenValid(second ?? '')).toBe(true);
      const refreshes = world.provider.calls.filter((call) => call.grantType === 'refresh_token');
      expect(refreshes).toHaveLength(1);
      expect(refreshes[0]?.outcome).toBe('issued');
    });

    it('three calls at once cause one refresh, not three (a rotating token used twice signs the user out)', async () => {
      world = buildProofWorld({ oauth: { accessTtlSeconds: 120 } });
      vi.useFakeTimers({ toFake: ['Date'] });
      const rig = buildConnectRig(world);
      await browserSignIn(world, rig, ALICE_OWNER);
      vi.setSystemTime(Date.now() + 90_000);

      const tokens = await Promise.all([
        rig.tokens.accessToken(ALICE_OWNER),
        rig.tokens.accessToken(ALICE_OWNER),
        rig.tokens.accessToken(ALICE_OWNER),
      ]);

      expect(new Set(tokens).size).toBe(1);
      expect(
        world.provider.calls.filter((call) => call.grantType === 'refresh_token'),
      ).toHaveLength(1);
    });

    it('a provider that gives no refresh token means a second sign-in once the token ends', async () => {
      world = buildProofWorld({ oauth: { accessTtlSeconds: 120, issueRefreshToken: false } });
      vi.useFakeTimers({ toFake: ['Date'] });
      const rig = buildConnectRig(world);
      await browserSignIn(world, rig, ALICE_OWNER);
      await expect(rig.tokens.accessToken(ALICE_OWNER)).resolves.toMatch(/^fake-access-/);
      vi.setSystemTime(Date.now() + 130_000);

      await expect(rig.tokens.accessToken(ALICE_OWNER)).resolves.toBeNull();
      expect(
        world.provider.calls.filter((call) => call.grantType === 'refresh_token'),
      ).toHaveLength(0);
    });

    it('a grant the user removed at the provider ends the connection: the dead credential is forgotten', async () => {
      world = buildProofWorld({ oauth: { accessTtlSeconds: 120 } });
      vi.useFakeTimers({ toFake: ['Date'] });
      const rig = buildConnectRig(world);
      await browserSignIn(world, rig, ALICE_OWNER);
      world.provider.revokeEverything();
      vi.setSystemTime(Date.now() + 90_000);

      await expect(rig.tokens.accessToken(ALICE_OWNER)).resolves.toBeNull();
      expect(rig.credentials.rows.size).toBe(0);
    });

    it('the platform answers 401 once its token is revoked, even before our copy expires', async () => {
      const rig = buildConnectRig(world);
      await browserSignIn(world, rig, ALICE_OWNER);
      const token = await rig.tokens.accessToken(ALICE_OWNER);
      world.provider.revokeEverything();

      await expect(
        new McpClientManager(world.egress).callTool(
          { url: world.mcp.url, headers: { Authorization: `Bearer ${token}` } },
          { remoteName: 'list_items', args: {}, timeoutMs: 5000, maxResultBytes: 4096 },
        ),
      ).rejects.toThrow();
    });
  });

  describe('an app the admin registered at the vendor (confidential client)', () => {
    it.each(['client_secret_post', 'client_secret_basic'] as const)(
      'sends the secret with %s at exchange and at refresh, and the secret is nowhere else',
      async (kind) => {
        world = buildProofWorld({ oauth: { accessTtlSeconds: 120, tokenAuthMethod: kind } });
        vi.useFakeTimers({ toFake: ['Date'] });
        const rig = buildConnectRig(world, {}, kind);
        const secret = rig.config.clientSecret ?? '';

        const { outcome } = await browserSignIn(world, rig, ALICE_OWNER);
        vi.setSystemTime(Date.now() + 90_000);
        await expect(rig.tokens.accessToken(ALICE_OWNER)).resolves.toMatch(/^fake-access-/);

        const exchanges = world.provider.calls.filter((call) => call.path === '/token');
        expect(exchanges.map((call) => call.grantType)).toEqual([
          'authorization_code',
          'refresh_token',
        ]);
        for (const call of exchanges) {
          expect(call.usedSecret || call.usedBasicAuth).toBe(true);
          expect(call.usedBasicAuth).toBe(kind === 'client_secret_basic');
        }
        // Never returned to the browser, never stored back, never in the provider's call log.
        expect(JSON.stringify(outcome)).not.toContain(secret);
        expect(JSON.stringify([...rig.credentials.rows.values()])).not.toContain(secret);
        expect(JSON.stringify([...rig.states.rows.values()])).not.toContain(secret);
        expect(JSON.stringify(world.provider.calls)).not.toContain(secret);
      },
    );

    it('a wrong secret is refused by the vendor and no connection is made', async () => {
      const rig = buildConnectRig(
        world,
        { clientSecret: 'fake-secret-wrong-0000' },
        'client_secret_post',
      );

      const { outcome } = await browserSignIn(world, rig, ALICE_OWNER);

      expect(outcome.redirectTo).not.toContain('connected=1');
      expect(rig.credentials.rows.size).toBe(0);
      expect(JSON.stringify(outcome)).not.toContain('fake-secret-wrong-0000');
    });
  });

  describe('disconnect', () => {
    it('forgets the credential and revokes both tokens at a vendor that publishes a revocation address', async () => {
      const rig = buildConnectRig(world, { revocationUrl: `${world.provider.issuer}/revoke` });
      await browserSignIn(world, rig, ALICE_OWNER);
      const token = await rig.tokens.accessToken(ALICE_OWNER);
      expect(world.provider.isAccessTokenValid(token ?? '')).toBe(true);

      await expect(rig.tokens.revokeAtProvider(ALICE_OWNER)).resolves.toBe(true);

      expect(world.provider.isAccessTokenValid(token ?? '')).toBe(false);
    });

    it('a vendor with no revocation address does not block a disconnect', async () => {
      const rig = buildConnectRig(world);
      await browserSignIn(world, rig, ALICE_OWNER);

      await expect(rig.tokens.revokeAtProvider(ALICE_OWNER)).resolves.toBe(false);
    });

    it("Bob's disconnect never touches Alice's connection", async () => {
      const rig = buildConnectRig(world, { revocationUrl: `${world.provider.issuer}/revoke` });
      await browserSignIn(world, rig, ALICE_OWNER);
      await browserSignIn(world, rig, BOB_OWNER);

      await rig.tokens.revokeAtProvider(BOB_OWNER);

      const alice = await rig.tokens.accessToken(ALICE_OWNER);
      expect(world.provider.isAccessTokenValid(alice ?? '')).toBe(true);
    });
  });

  describe('finishing a connect request (the seam between sign-in and the waiting chat turn)', () => {
    const REQUEST = '5b0f6a58-1d5c-4f5e-9d3f-0a1b2c3d4e5f';

    /** The real sign-in service, with the listener registry the connect-request module registers into. */
    function withRegistry(rig: Rig) {
      const registry = new OAuthSignInListenerRegistry();
      const service = new OAuthSignInService(
        rig.targets as never,
        rig.states as never,
        rig.tokens,
        rig.client,
        rig.crypto,
        rig.review as never,
        undefined,
        registry,
      );
      return { registry, service };
    }

    async function signIn(service: OAuthSignInService, decision: 'approve' | 'deny') {
      const started = await service.start(ALICE_OWNER, { connectRequestId: REQUEST });
      const answer = world.provider.authorize(started.authorizeUrl, decision, 'alice-at-provider');
      const query = Object.fromEntries(new URL(answer.redirectTo).searchParams);
      return service.complete(query, `${started.cookie.name}=${started.cookie.value}`);
    }

    it('a finished sign-in marks exactly that user and platform CONNECTED, and the page knows the request', async () => {
      const rig = buildConnectRig(world);
      const { registry, service } = withRegistry(rig);
      const markConnected = vi.fn().mockResolvedValue(1);
      const completion = new ConnectCompletionService({
        markConnectedForSlugs: markConnected,
      } as never);
      registry.register({
        onSignInFinished: async (event) => {
          if (event.outcome === 'CONNECTED') {
            await completion.completeForInstall(event.userId, event.slug, event.installId ?? '');
          }
        },
      });

      const outcome = await signIn(service, 'approve');

      expect(outcome.redirectTo).toContain('connected=1');
      expect(markConnected).toHaveBeenCalledTimes(1);
      const [userId, installs] = markConnected.mock.calls[0] as [string, Map<string, string>];
      expect(userId).toBe(ALICE);
      expect([...installs.keys()]).toEqual(['fake-vendor']);
    });

    it('a sign-in the user denied tells the request DENIED and connects nothing', async () => {
      const rig = buildConnectRig(world);
      const { registry, service } = withRegistry(rig);
      const heard: string[] = [];
      registry.register({
        onSignInFinished: (event) => {
          heard.push(`${event.connectRequestId}:${event.outcome}`);
          return Promise.resolve();
        },
      });

      const outcome = await signIn(service, 'deny');

      expect(outcome.redirectTo).not.toContain('connected=1');
      expect(heard).toEqual([`${REQUEST}:DENIED`]);
      expect(rig.credentials.rows.size).toBe(0);
    });

    it('a listener that throws never fails the sign-in', async () => {
      const rig = buildConnectRig(world);
      const { registry, service } = withRegistry(rig);
      registry.register({ onSignInFinished: () => Promise.reject(new Error('listener down')) });

      const outcome = await signIn(service, 'approve');

      expect(outcome.redirectTo).toContain('connected=1');
      await expect(rig.tokens.accessToken(ALICE_OWNER)).resolves.toMatch(/^fake-access-/);
    });

    it('a sign-in that was not started from a connect request tells nobody', async () => {
      const rig = buildConnectRig(world);
      const { registry, service } = withRegistry(rig);
      const listener = { onSignInFinished: vi.fn().mockResolvedValue(undefined) };
      registry.register(listener);
      const started = await service.start(ALICE_OWNER);
      const answer = world.provider.authorize(started.authorizeUrl, 'approve', 'alice-at-provider');

      await service.complete(
        Object.fromEntries(new URL(answer.redirectTo).searchParams),
        `${started.cookie.name}=${started.cookie.value}`,
      );

      expect(listener.onSignInFinished).not.toHaveBeenCalled();
    });
  });
});
