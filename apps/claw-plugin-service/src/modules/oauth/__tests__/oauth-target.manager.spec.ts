import { AuthKind } from '../../../common/enums/auth-kind.enum';
import { McpTransport } from '../../../common/enums/mcp-transport.enum';
import { OAuthTokenAuthMethod } from '../../../common/enums/oauth-token-auth-method.enum';
import { RuntimeKind } from '../../../common/enums/runtime-kind.enum';
import { type PluginManifestInput } from '../../catalog/schemas/plugin-manifest.schema';
import { WEATHER_MANIFEST } from '../../seeding/constants/manifests/weather.manifest';
import { type ResolvedOAuthApp } from '../../oauth-apps/types/oauth-app.types';
import { OAuthTargetManager } from '../managers/oauth-target.manager';
import { INSTALL_OWNER, SERVER_OWNER } from './oauth-fixtures';

const SERVER_URL = 'https://mcp.vendor.example.com/mcp';
const APP_SECRET = 'fixture-app-secret-NOT-REAL-9';

const APP: ResolvedOAuthApp = {
  name: 'google',
  clientId: 'app-client-id',
  clientSecret: APP_SECRET,
  tokenAuthMethod: OAuthTokenAuthMethod.CLIENT_SECRET_BASIC,
  scopeSeparator: ',',
  extraAuthorizeParams: { access_type: 'offline', prompt: 'consent' },
  usePkce: false,
  authorizeUrl: null,
  tokenUrl: null,
  revocationUrl: 'https://oauth.vendor.example.com/revoke',
};

const manifestOf = (oauth: Record<string, unknown>, remote = true): PluginManifestInput =>
  ({
    ...WEATHER_MANIFEST,
    slug: 'vendor-platform',
    runtime: remote
      ? {
          kind: RuntimeKind.MCP_REMOTE,
          server: { url: SERVER_URL, transport: McpTransport.STREAMABLE_HTTP },
        }
      : WEATHER_MANIFEST.runtime,
    auth: { kind: AuthKind.OAUTH2_PKCE, oauth: { scopes: ['read'], pkce: true, ...oauth } },
  }) as PluginManifestInput;

const STATIC = {
  authorizeUrl: 'https://oauth.vendor.example.com/authorize',
  tokenUrl: 'https://oauth.vendor.example.com/token',
};

function build(options: {
  manifest?: PluginManifestInput;
  app?: ResolvedOAuthApp | null;
  server?: { url: string; authKind: string; oauthConfig: unknown } | null;
}) {
  const repository = {
    findInstall: vi
      .fn()
      .mockImplementation((userId: string) =>
        Promise.resolve(
          userId === INSTALL_OWNER.userId && options.manifest !== undefined
            ? { slug: 'vendor-platform', manifest: options.manifest }
            : null,
        ),
      ),
    findServer: vi
      .fn()
      .mockImplementation((userId: string) =>
        Promise.resolve(
          userId === SERVER_OWNER.userId && options.server !== null && options.server !== undefined
            ? { slug: 'mcpabc12345', ...options.server }
            : null,
        ),
      ),
  };
  const apps = { forSlug: vi.fn().mockResolvedValue(options.app ?? null) };
  const discovery = {
    configFor: vi.fn().mockResolvedValue({
      authorizeUrl: 'https://auth.vendor.example.com/authorize',
      tokenUrl: 'https://auth.vendor.example.com/token',
      clientId: 'dcr-1',
      scopes: ['read'],
      resource: SERVER_URL,
    }),
    endpointsFor: vi.fn().mockResolvedValue({
      authorizeUrl: 'https://auth.vendor.example.com/authorize',
      tokenUrl: 'https://auth.vendor.example.com/token',
      scopes: [],
      resource: SERVER_URL,
      issuer: 'https://auth.vendor.example.com',
      revocationUrl: null,
    }),
  };
  const manager = new OAuthTargetManager(repository as never, apps as never, discovery as never);
  return { manager, repository, apps, discovery };
}

describe('OAuthTargetManager', () => {
  describe('an installed platform', () => {
    it('lays the admin app over the manifest addresses: id, secret, method, separator, extra parameters', async () => {
      const { manager, discovery } = build({ manifest: manifestOf(STATIC), app: APP });

      const target = await manager.load(INSTALL_OWNER);

      expect(target?.config).toMatchObject({
        ...STATIC,
        clientId: 'app-client-id',
        clientSecret: APP_SECRET,
        tokenAuthMethod: OAuthTokenAuthMethod.CLIENT_SECRET_BASIC,
        scopeSeparator: ',',
        extraAuthorizeParams: { access_type: 'offline', prompt: 'consent' },
        usePkce: false,
        revocationUrl: 'https://oauth.vendor.example.com/revoke',
        scopes: ['read'],
      });
      expect(discovery.endpointsFor).not.toHaveBeenCalled();
    });

    it('lets the app win over a client id written in the manifest', async () => {
      const { manager } = build({
        manifest: manifestOf({ ...STATIC, clientId: 'manifest-id' }),
        app: APP,
      });

      expect((await manager.load(INSTALL_OWNER))?.config?.clientId).toBe('app-client-id');
    });

    it('takes the addresses from the server when the entry writes none down and an app brings the client', async () => {
      const { manager, discovery } = build({ manifest: manifestOf({ discovery: true }), app: APP });

      const target = await manager.load(INSTALL_OWNER);

      expect(discovery.endpointsFor).toHaveBeenCalledWith(SERVER_URL, ['read']);
      expect(target?.config).toMatchObject({
        authorizeUrl: 'https://auth.vendor.example.com/authorize',
        clientId: 'app-client-id',
        clientSecret: APP_SECRET,
        resource: SERVER_URL,
      });
    });

    it('sends a sign-in only to the two addresses the admin saved, whatever the server publishes', async () => {
      const saved = {
        authorizeUrl: 'https://vendor.example.com/oauth/authorize',
        tokenUrl: 'https://vendor.example.com/oauth/token',
      };
      const { manager, discovery } = build({
        manifest: manifestOf({ discovery: true }),
        app: { ...APP, ...saved },
      });

      const config = (await manager.load(INSTALL_OWNER))?.config;

      expect(config).toMatchObject(saved);
      expect(discovery.endpointsFor).not.toHaveBeenCalled();
      expect(discovery.configFor).not.toHaveBeenCalled();
    });

    it('uses a public client id from the manifest as before, with no secret', async () => {
      const { manager } = build({ manifest: manifestOf({ ...STATIC, clientId: 'public-id' }) });

      const config = (await manager.load(INSTALL_OWNER))?.config;

      expect(config).toEqual({ ...STATIC, scopes: ['read'], clientId: 'public-id' });
    });

    it('signs in by discovery when there is no app and no client id', async () => {
      const { manager, discovery } = build({ manifest: manifestOf({ discovery: true }) });

      const target = await manager.load(INSTALL_OWNER);

      expect(discovery.configFor).toHaveBeenCalledWith(SERVER_URL, ['read']);
      expect(target?.config?.clientId).toBe('dcr-1');
    });

    it('has no sign-in when discovery gives no client (the platform needs an admin app)', async () => {
      const { manager, discovery } = build({ manifest: manifestOf({ ...STATIC }) });
      discovery.configFor.mockResolvedValue(null);

      expect(await manager.load(INSTALL_OWNER)).toMatchObject({ usesOAuth: true, config: null });
    });

    it('never discovers for an entry that is not an MCP server', async () => {
      const { manager, discovery } = build({ manifest: manifestOf({ ...STATIC }, false) });

      expect(await manager.load(INSTALL_OWNER)).toMatchObject({ usesOAuth: true, config: null });
      expect(discovery.configFor).not.toHaveBeenCalled();
    });

    it("reports a plugin that does not use OAuth, and another user's install as not found", async () => {
      const plain = build({ manifest: WEATHER_MANIFEST });
      const mine = build({ manifest: manifestOf(STATIC) });

      expect(await plain.manager.load(INSTALL_OWNER)).toMatchObject({
        usesOAuth: false,
        config: null,
      });
      expect(await mine.manager.load({ ...INSTALL_OWNER, userId: 'user-2' })).toBeNull();
      expect(mine.apps.forSlug).not.toHaveBeenCalled();
    });
  });

  describe("the user's own server", () => {
    const own = (oauthConfig: unknown) => ({
      url: SERVER_URL,
      authKind: AuthKind.OAUTH2_PKCE,
      oauthConfig,
    });

    it('uses what the user typed', async () => {
      const typed = { ...STATIC, clientId: 'mine', scopes: ['a'] };
      const { manager, discovery } = build({ server: own(typed) });

      expect((await manager.load(SERVER_OWNER))?.config).toEqual(typed);
      expect(discovery.configFor).not.toHaveBeenCalled();
    });

    it('discovers the addresses and a client from the address alone', async () => {
      const { manager, discovery } = build({ server: own({ discover: true, scopes: ['x'] }) });

      const target = await manager.load(SERVER_OWNER);

      expect(discovery.configFor).toHaveBeenCalledWith(SERVER_URL, ['x']);
      expect(target?.config?.clientId).toBe('dcr-1');
    });

    it("has no sign-in for a damaged config, and no target for somebody else's server", async () => {
      const damaged = build({ server: own({ nonsense: true }) });
      const theirs = build({ server: own({ discover: true }) });

      expect(await damaged.manager.load(SERVER_OWNER)).toMatchObject({
        usesOAuth: true,
        config: null,
      });
      expect(await theirs.manager.load({ ...SERVER_OWNER, userId: 'user-2' })).toBeNull();
    });

    it('skips OAuth for a server that uses a token', async () => {
      const { manager } = build({
        server: { url: SERVER_URL, authKind: AuthKind.BEARER_TOKEN, oauthConfig: null },
      });

      expect(await manager.load(SERVER_OWNER)).toMatchObject({ usesOAuth: false });
    });
  });
});
