import { Logger } from '@nestjs/common';

import { OAuthOwnerKind } from '../../../common/enums/oauth-owner-kind.enum';
import { CredentialCryptoManager } from '../../installs/managers/credential-crypto.manager';
import { McpClientManager } from '../../mcp-servers/managers/mcp-client.manager';
import { OAuthDiscoveryClient } from '../../oauth/clients/oauth-discovery.client';
import { OAuthDiscoveryManager } from '../../oauth/managers/oauth-discovery.manager';
import { MemoryDiscovery } from '../../oauth/__tests__/oauth-discovery.fixtures';
import { type OAuthOwner } from '../../oauth/types/oauth.types';
import { buildProofWorld, type ProofWorld } from '../proof-kit';
import { browserSignIn, buildConnectRig } from './connect-rig';

/**
 * A platform whose server publishes its own sign-in (the MCP authorization flow): find the sign-in
 * addresses, register our app once, sign in, and read. The far side is the proof kit; the discovery,
 * egress guard, sign-in and MCP client are the real classes.
 */

const ALICE_OWNER: OAuthOwner = {
  kind: OAuthOwnerKind.SERVER,
  userId: 'user-alice',
  id: '7a1c2d3e-4b5f-4a6b-8c7d-9e0f1a2b3c4d',
};

function discoveryOver(world: ProofWorld) {
  const repository = new MemoryDiscovery();
  const manager = new OAuthDiscoveryManager(
    new OAuthDiscoveryClient(world.egress),
    repository as never,
    new CredentialCryptoManager(),
    { loadOAuthDiscovery: vi.fn().mockResolvedValue({ timeoutMs: 5000, cacheHours: 24 }) } as never,
    { evaluate: vi.fn().mockResolvedValue({ allowed: true }) } as never,
  );
  return { manager, repository };
}

describe('a platform that publishes its own sign-in', () => {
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

  it('discovers the addresses, registers once, signs in and reads, with the resource bound to the server', async () => {
    const world = buildProofWorld({ listWithoutToken: false });
    const { manager } = discoveryOver(world);

    const config = await manager.configFor(world.mcp.url);

    expect(config).not.toBeNull();
    expect(config?.issuer).toBe(world.provider.issuer);
    expect(config?.authorizeUrl.startsWith(world.provider.issuer)).toBe(true);
    expect(config?.resource).toBe(world.mcp.url);
    const rig = buildConnectRig(world, config ?? {});
    const { outcome } = await browserSignIn(world, rig, ALICE_OWNER);
    expect(outcome.redirectTo).toContain('connected=1');
    const token = await rig.tokens.accessToken(ALICE_OWNER);
    world.mcp.seed('provider-account-of-user-alice', 'alice plan');
    const read = await new McpClientManager(world.egress).callTool(
      { url: world.mcp.url, headers: { Authorization: `Bearer ${token}` } },
      { remoteName: 'list_items', args: {}, timeoutMs: 5000, maxResultBytes: 4096 },
    );
    expect(JSON.stringify(read)).toContain('alice plan');
  });

  it('registers our app once for everyone who connects to that server', async () => {
    const world = buildProofWorld({ listWithoutToken: false });
    const { manager } = discoveryOver(world);

    const first = await manager.configFor(world.mcp.url);
    const second = await manager.configFor(world.mcp.url);

    expect(second?.clientId).toBe(first?.clientId);
    expect(world.provider.calls.filter((call) => call.path === '/register')).toHaveLength(1);
  });

  it('refuses metadata whose issuer is not the address it was read from', async () => {
    const world = buildProofWorld({
      listWithoutToken: false,
      oauth: { metadataIssuer: 'https://login.other-vendor.example.com' },
    });
    const { manager } = discoveryOver(world);

    await expect(manager.configFor(world.mcp.url)).resolves.toBeNull();
    expect(world.provider.calls.filter((call) => call.path === '/register')).toHaveLength(0);
  });

  it('refuses metadata that sends the token endpoint to a private address', async () => {
    const world = buildProofWorld({
      listWithoutToken: false,
      oauth: { metadataTokenEndpoint: 'https://10.0.0.5/token' },
    });
    const { manager } = discoveryOver(world);

    await expect(manager.configFor(world.mcp.url)).resolves.toBeNull();
    expect(world.provider.calls.filter((call) => call.path === '/register')).toHaveLength(0);
  });

  it('a provider that offers no registration cannot be signed in to without an admin app', async () => {
    const world = buildProofWorld({
      listWithoutToken: false,
      oauth: { supportsRegistration: false },
    });
    const { manager } = discoveryOver(world);

    await expect(manager.configFor(world.mcp.url)).resolves.toBeNull();
    // The addresses are still known, so an admin app can use them (the "needs admin setup" state).
    await expect(manager.endpointsFor(world.mcp.url)).resolves.not.toBeNull();
  });

  it('a provider that resolves to a private address is refused by the guard, with nothing sent', async () => {
    const world = buildProofWorld({ listWithoutToken: false });
    world.resolveTo(world.provider.host, '10.0.0.7');
    const { manager } = discoveryOver(world);

    await expect(manager.configFor(world.mcp.url)).resolves.toBeNull();
    expect(world.transport.countFor(world.provider.host)).toBe(0);
  });
});
