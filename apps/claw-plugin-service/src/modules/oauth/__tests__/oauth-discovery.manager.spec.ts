import { Logger } from '@nestjs/common';

import { OAuthTokenAuthMethod } from '../../../common/enums/oauth-token-auth-method.enum';
import { CredentialCryptoManager } from '../../installs/managers/credential-crypto.manager';
import { OAuthDiscoveryClient } from '../clients/oauth-discovery.client';
import { OAuthDiscoveryManager } from '../managers/oauth-discovery.manager';
import {
  AS_URL,
  buildWeb,
  DCR_SECRET,
  happyWeb,
  ISSUER,
  issuerDoc,
  json,
  MemoryDiscovery,
  notFound,
  PRM_URL,
  REGISTER_URL,
  resourceDoc,
  SERVER,
} from './oauth-discovery.fixtures';

function build(web = happyWeb(), resolve?: (host: string) => string[]) {
  const { transport, egress } = buildWeb(web, resolve);
  const repository = new MemoryDiscovery();
  const hostRules = { evaluate: vi.fn().mockResolvedValue({ allowed: true }) };
  const settings = {
    loadOAuthDiscovery: vi.fn().mockResolvedValue({ timeoutMs: 5000, cacheHours: 24 }),
  };
  const manager = new OAuthDiscoveryManager(
    new OAuthDiscoveryClient(egress),
    repository as never,
    new CredentialCryptoManager(),
    settings as never,
    hostRules as never,
  );
  return { manager, transport, repository, web, hostRules };
}

/** The host of every request sent, written as `METHOD url`. */
const hostsOf = (seen: readonly string[]): string[] =>
  seen.map((entry) => new URL(entry.slice(entry.indexOf(' ') + 1)).hostname);

describe('OAuthDiscoveryManager', () => {
  let warnings: string[];

  beforeEach(() => {
    vi.stubEnv('JWT_SECRET', 'x'.repeat(32));
    vi.stubEnv('PLUGIN_DATABASE_URL', 'postgresql://localhost:5432/claw_plugin');
    vi.stubEnv('AUTH_SERVICE_URL', 'https://auth-service:4001');
    vi.stubEnv('INTER_SERVICE_AUTH_TOKEN', 'x'.repeat(32));
    vi.stubEnv('PLUGIN_ENCRYPTION_KEY', 'd4'.repeat(32));
    vi.stubEnv('CLAW_HOSTNAME', 'claw.test');
    vi.resetModules();
    warnings = [];
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(
      (message) => void warnings.push(String(message)),
    );
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('follows the 401 challenge to the resource, then the issuer, and registers a public client', async () => {
    const { manager, transport } = build();

    const config = await manager.configFor(SERVER);

    expect(config).toMatchObject({
      authorizeUrl: `${ISSUER}/authorize`,
      tokenUrl: `${ISSUER}/token`,
      clientId: 'dcr-client-1',
      clientSecret: null,
      tokenAuthMethod: OAuthTokenAuthMethod.NONE,
      resource: SERVER,
      issuer: ISSUER,
      revocationUrl: `${ISSUER}/revoke`,
      scopes: ['read'],
    });
    expect(transport.seen).toEqual([
      `GET ${SERVER}`,
      `GET ${PRM_URL}`,
      `GET ${AS_URL}`,
      `POST ${REGISTER_URL}`,
    ]);
    const registration = JSON.parse(transport.bodies[3] ?? '{}') as Record<string, unknown>;
    expect(registration).toMatchObject({
      redirect_uris: ['https://claw.test/api/v1/plugins/oauth/callback'],
      token_endpoint_auth_method: 'none',
      response_types: ['code'],
    });
  });

  it('keeps what it learned sealed, and asks the network only once for a fresh result', async () => {
    const { manager, transport, repository } = build();

    await manager.configFor(SERVER);
    const again = await manager.configFor(SERVER);

    expect(again?.clientId).toBe('dcr-client-1');
    expect(transport.seen).toHaveLength(4);
    const stored = JSON.stringify([...repository.rows.values()]);
    for (const clear of ['dcr-client-1', ISSUER, 'authorize', SERVER])
      expect(stored).not.toContain(clear);
  });

  it('asks for the secret method the server lists when it has no public client, and seals the secret', async () => {
    const web = happyWeb();
    web.set(
      `GET ${AS_URL}`,
      json(issuerDoc({ token_endpoint_auth_methods_supported: ['client_secret_post'] })),
    );
    web.set(
      `POST ${REGISTER_URL}`,
      json({ client_id: 'dcr-2', client_secret: DCR_SECRET, client_secret_expires_at: 0 }, 201),
    );
    const { manager, transport, repository } = build(web);

    const config = await manager.configFor(SERVER);

    expect(config).toMatchObject({
      clientSecret: DCR_SECRET,
      tokenAuthMethod: OAuthTokenAuthMethod.CLIENT_SECRET_POST,
    });
    expect(JSON.parse(transport.bodies[3] ?? '{}')).toMatchObject({
      token_endpoint_auth_method: 'client_secret_post',
    });
    expect(JSON.stringify([...repository.rows.values()])).not.toContain(DCR_SECRET);
  });

  it('refuses a registration that answers a secret method with no secret', async () => {
    const web = happyWeb();
    web.set(
      `GET ${AS_URL}`,
      json(issuerDoc({ token_endpoint_auth_methods_supported: ['client_secret_post'] })),
    );
    web.set(`POST ${REGISTER_URL}`, json({ client_id: 'dcr-3' }, 201));
    const { manager } = build(web);

    expect(await manager.configFor(SERVER)).toBeNull();
  });

  it("refuses metadata for a different resource (a server cannot borrow another server's issuer)", async () => {
    const web = happyWeb();
    web.set(
      `GET ${PRM_URL}`,
      json(resourceDoc({ resource: 'https://other.vendor.example.com/mcp' })),
    );
    const { manager } = build(web);

    expect(await manager.configFor(SERVER)).toBeNull();
    expect(warnings.join(' ')).toContain('RESOURCE_MISMATCH');
  });

  it('stops at a host an admin DENY rule names, and does not register there', async () => {
    const { manager, transport, hostRules } = build();
    hostRules.evaluate.mockImplementation(({ host }: { host: string }) =>
      Promise.resolve(
        host === 'auth.vendor.example.com'
          ? { allowed: false, reason: 'DENIED_BY_RULE' }
          : { allowed: true },
      ),
    );

    expect(await manager.configFor(SERVER)).toBeNull();
    expect(transport.count('POST')).toBe(0);
  });

  it('does not treat an allow-list miss as a refusal (the list is for servers users add)', async () => {
    const { manager, hostRules } = build();
    hostRules.evaluate.mockResolvedValue({ allowed: false, reason: 'NOT_IN_ALLOW_LIST' });

    expect((await manager.configFor(SERVER))?.clientId).toBe('dcr-client-1');
  });

  it('accepts a real vendor list longer than 32 scopes and asks for all of it', async () => {
    const web = happyWeb();
    const long = Array.from({ length: 136 }, (_, index) => `scope:${String(index)}`);
    web.set(`GET ${PRM_URL}`, json(resourceDoc({ scopes_supported: long })));
    const { manager } = build(web);
    expect((await manager.configFor(SERVER))?.scopes).toEqual(long);
    expect(warnings).toEqual([]);
  });

  it("does not ask for an issuer's whole catalogue when the server lists no scopes", async () => {
    const web = happyWeb();
    const all = Array.from({ length: 405 }, (_, index) => `scope:${String(index)}`);
    web.set(`GET ${PRM_URL}`, json(resourceDoc({ scopes_supported: undefined })));
    web.set(`GET ${AS_URL}`, json(issuerDoc({ scopes_supported: all })));
    expect((await build(web).manager.configFor(SERVER))?.scopes).toEqual([]);
    web.set(`GET ${AS_URL}`, json(issuerDoc({ scopes_supported: all.slice(0, 32) })));
    expect((await build(web).manager.configFor(SERVER))?.scopes).toHaveLength(32);
  });

  it('still refuses an unbounded scope list', async () => {
    const web = happyWeb();
    const huge = Array.from({ length: 513 }, (_, index) => `s${String(index)}`);
    web.set(`GET ${PRM_URL}`, json(resourceDoc({ scopes_supported: huge })));
    expect(await build(web).manager.configFor(SERVER)).toBeNull();
    expect(warnings).toEqual(['discover: BAD_METADATA']);
  });

  it('says whether a user could sign in with no app, and registers nothing to find out', async () => {
    const good = build();
    expect(await good.manager.canSelfRegister(SERVER)).toBe(true);
    expect(good.transport.count('POST')).toBe(0);
    const web = happyWeb();
    web.set(`GET ${AS_URL}`, json(issuerDoc({ registration_endpoint: undefined })));
    expect(await build(web).manager.canSelfRegister(SERVER)).toBe(false);
  });

  it('refuses an issuer that is not the address its metadata was read from (mix-up)', async () => {
    const web = happyWeb();
    web.set(`GET ${AS_URL}`, json(issuerDoc({ issuer: 'https://evil.example.org' })));
    const { manager, transport } = build(web);

    expect(await manager.configFor(SERVER)).toBeNull();
    expect(warnings.join(' ')).toContain('ISSUER_MISMATCH');
    expect(transport.count('POST')).toBe(0);
  });

  it('refuses an endpoint on another origin than the issuer', async () => {
    for (const field of [
      'authorization_endpoint',
      'token_endpoint',
      'registration_endpoint',
      'revocation_endpoint',
    ]) {
      const web = happyWeb();
      web.set(
        `GET ${AS_URL}`,
        json(issuerDoc({ [field]: 'https://login.elsewhere.example.net/x' })),
      );
      const { manager, transport } = build(web);

      expect(await manager.configFor(SERVER), field).toBeNull();
      expect(transport.count('POST'), field).toBe(0);
    }
  });

  it('refuses metadata that points at a private address, by literal or by name', async () => {
    const literal = happyWeb();
    literal.set(`GET ${AS_URL}`, json(issuerDoc({ token_endpoint: 'https://10.0.0.5/token' })));
    const named = happyWeb();
    const { manager: byLiteral } = build(literal);
    const { manager: byName, transport } = build(named, (host) =>
      host === 'auth.vendor.example.com' ? ['169.254.169.254'] : ['93.184.216.34'],
    );

    expect(await byLiteral.configFor(SERVER)).toBeNull();
    expect(await byName.configFor(SERVER)).toBeNull();
    expect(hostsOf(transport.seen)).not.toContain('auth.vendor.example.com');
  });

  it('refuses an authorization server named by the resource when it is an internal address', async () => {
    const web = happyWeb();
    web.set(
      `GET ${PRM_URL}`,
      json(resourceDoc({ authorization_servers: ['https://192.168.1.10', 'https://localhost'] })),
    );
    const { manager } = build(web);

    expect(await manager.configFor(SERVER)).toBeNull();
  });

  it('refuses a server that does not advertise S256 PKCE', async () => {
    for (const methods of [undefined, ['plain']]) {
      const web = happyWeb();
      web.set(`GET ${AS_URL}`, json(issuerDoc({ code_challenge_methods_supported: methods })));
      const { manager } = build(web);

      expect(await manager.configFor(SERVER)).toBeNull();
      expect(warnings.join(' ')).toContain('NO_PKCE');
    }
  });

  it('ignores a challenge that points the metadata at another origin', async () => {
    const web = happyWeb();
    web.set(
      `GET ${SERVER}`,
      json({}, 401, {
        'www-authenticate': 'Bearer resource_metadata="https://evil.example.org/prm"',
      }),
    );
    web.set(`GET ${PRM_URL}`, json(resourceDoc()));
    const { manager, transport } = build(web);

    const config = await manager.configFor(SERVER);

    expect(config?.clientId).toBe('dcr-client-1');
    expect(hostsOf(transport.seen)).not.toContain('evil.example.org');
  });

  it('treats a server with no resource metadata as its own authorization server', async () => {
    const web = new Map([
      [`GET ${SERVER}`, notFound()],
      [
        `GET https://mcp.vendor.example.com/.well-known/oauth-authorization-server`,
        json(
          issuerDoc({
            issuer: 'https://mcp.vendor.example.com',
            authorization_endpoint: 'https://mcp.vendor.example.com/authorize',
            token_endpoint: 'https://mcp.vendor.example.com/token',
            registration_endpoint: 'https://mcp.vendor.example.com/register',
            revocation_endpoint: undefined,
          }),
        ),
      ],
      [`POST https://mcp.vendor.example.com/register`, json({ client_id: 'legacy-1' }, 201)],
    ]);
    const { manager } = build(web as never);

    const config = await manager.configFor(SERVER);

    expect(config).toMatchObject({
      clientId: 'legacy-1',
      issuer: 'https://mcp.vendor.example.com',
    });
  });

  it('gives the addresses without a client when there is no registration endpoint, and no sign-in for the user', async () => {
    const web = happyWeb();
    web.set(`GET ${AS_URL}`, json(issuerDoc({ registration_endpoint: undefined })));
    const { manager } = build(web);

    expect(await manager.configFor(SERVER)).toBeNull();
    expect(await manager.endpointsFor(SERVER)).toMatchObject({
      authorizeUrl: `${ISSUER}/authorize`,
    });
  });

  it('does not register a client when only the addresses are wanted', async () => {
    const { manager, transport } = build();

    await manager.endpointsFor(SERVER);

    expect(transport.count('POST')).toBe(0);
  });

  it("refuses a registration the server answers with an error or with someone else's redirect", async () => {
    const failing = happyWeb();
    failing.set(`POST ${REGISTER_URL}`, json({ error: 'invalid_redirect_uri' }, 400));
    const foreign = happyWeb();
    foreign.set(
      `POST ${REGISTER_URL}`,
      json({ client_id: 'c', redirect_uris: ['https://evil.example.org/cb'] }, 201),
    );

    expect(await build(failing).manager.configFor(SERVER)).toBeNull();
    expect(await build(foreign).manager.configFor(SERVER)).toBeNull();
    expect(warnings.join(' ')).toContain('REGISTRATION_FAILED');
  });

  it('keeps the registered client when the metadata cache lapses (no second registration)', async () => {
    const { manager, transport, repository } = build();
    await manager.configFor(SERVER);
    repository.expireAll();

    const again = await manager.configFor(SERVER);

    expect(again?.clientId).toBe('dcr-client-1');
    expect(transport.count('POST')).toBe(1);
    expect(transport.count(`GET ${AS_URL}`)).toBe(2);
  });

  it('registers again when the stored client secret has expired', async () => {
    const web = happyWeb();
    web.set(
      `GET ${AS_URL}`,
      json(issuerDoc({ token_endpoint_auth_methods_supported: ['client_secret_post'] })),
    );
    web.set(
      `POST ${REGISTER_URL}`,
      json(
        {
          client_id: 'short-lived',
          client_secret: DCR_SECRET,
          client_secret_expires_at: Math.floor(Date.now() / 1000) - 10,
        },
        201,
      ),
    );
    const { manager, transport } = build(web);

    await manager.configFor(SERVER);
    await manager.configFor(SERVER);

    expect(transport.count('POST')).toBe(2);
  });

  it('forgets a server so the next sign-in registers a new client', async () => {
    const { manager, transport } = build();
    await manager.configFor(SERVER);

    await manager.forget(SERVER);
    await manager.configFor(SERVER);

    expect(transport.count('POST')).toBe(2);
  });

  it('registers once when two sign-ins start together', async () => {
    const { manager, transport } = build();

    const [first, second] = await Promise.all([
      manager.configFor(SERVER),
      manager.configFor(SERVER),
    ]);

    expect(first?.clientId).toBe(second?.clientId);
    expect(transport.count('POST')).toBe(1);
  });

  it('two processes that refresh a lapsed server together end up on one registered client', async () => {
    let registered = 0;
    const web = happyWeb();
    web.set(`POST ${REGISTER_URL}`, () =>
      json({ client_id: `dcr-client-${String(++registered)}` }, 201),
    );
    const { manager: first, repository } = build(web);
    // The row exists but holds no client (an earlier sign-in only wanted the addresses).
    await first.endpointsFor(SERVER);
    repository.expireAll();
    // A second process: its own manager, the same table.
    // The second process writes a little later, after the first one has stored and read back its client.
    const later = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));
    const slowWrites = {
      find: repository.find.bind(repository),
      delete: repository.delete.bind(repository),
      insertIfAbsent: async (...args: Parameters<typeof repository.insertIfAbsent>) => {
        await later();
        return repository.insertIfAbsent(...args);
      },
      replaceIfUnchanged: async (...args: Parameters<typeof repository.replaceIfUnchanged>) => {
        await later();
        return repository.replaceIfUnchanged(...args);
      },
    };
    const second = new OAuthDiscoveryManager(
      new OAuthDiscoveryClient(buildWeb(web).egress),
      slowWrites as never,
      new CredentialCryptoManager(),
      {
        loadOAuthDiscovery: vi.fn().mockResolvedValue({ timeoutMs: 5000, cacheHours: 24 }),
      } as never,
      { evaluate: vi.fn().mockResolvedValue({ allowed: true }) } as never,
    );

    const [a, b] = await Promise.all([first.configFor(SERVER), second.configFor(SERVER)]);

    // Authorize with one client and exchange with another would fail the sign-in.
    expect(a?.clientId).toBeDefined();
    expect(a?.clientId).toBe(b?.clientId);
    expect((await first.configFor(SERVER))?.clientId).toBe(a?.clientId);
  });

  it('answers null for an address that is not a public https address, without a request', async () => {
    const { manager, transport } = build();

    for (const bad of [
      'http://mcp.vendor.example.com/mcp',
      'https://10.1.2.3/mcp',
      'https://localhost/mcp',
      'not a url',
    ]) {
      expect(await manager.configFor(bad)).toBeNull();
    }
    expect(transport.seen).toHaveLength(0);
  });

  it('logs a code only: no address, client id or secret', async () => {
    const web = happyWeb();
    web.set(`GET ${AS_URL}`, json(issuerDoc({ issuer: 'https://evil.example.org' })));
    const { manager } = build(web);

    await manager.configFor(SERVER);

    const text = warnings.join(' ');
    expect(text).not.toContain('evil.example.org');
    expect(text).not.toContain('vendor.example.com');
  });
});
