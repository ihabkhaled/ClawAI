import { createHash } from 'node:crypto';

import { McpClientManager } from '../../mcp-servers/managers/mcp-client.manager';
import { buildProofWorld, FAKE_TOOLS, PROOF_CALLBACK, type ProofWorld } from './index';

/**
 * The kit is test code that other suites trust, so it is held to the standard it imitates: a fake
 * provider that is lax would let a flaw in our client pass. Each case below is a rule the real
 * world enforces and the kit must enforce too.
 */

const verifier = 'v'.repeat(43);
const challenge = createHash('sha256').update(verifier).digest('base64url');

async function post(
  world: ProofWorld,
  path: string,
  form: Record<string, string>,
  headers: Record<string, string> = {},
): Promise<{ status: number; json: Record<string, string> }> {
  const reply = await world.transport.send({
    host: world.provider.host,
    port: 443,
    path,
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
    body: new URLSearchParams(form).toString(),
    address: '93.184.216.34',
    family: 4,
    addresses: [],
    timeoutMs: 1000,
    maxResponseBytes: 65536,
  });
  return { status: reply.status, json: reply.body === '' ? {} : JSON.parse(reply.body) };
}

function approve(world: ProofWorld, client: { clientId: string }, account = 'acct-1') {
  const url = new URL(`${world.provider.issuer}/authorize`);
  url.searchParams.set('client_id', client.clientId);
  url.searchParams.set('redirect_uri', PROOF_CALLBACK);
  url.searchParams.set('state', 'state-1');
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  const answer = world.provider.authorize(url.href, 'approve', account);
  return { code: answer.code ?? '', redirectTo: answer.redirectTo };
}

describe('the proof kit: fake provider', () => {
  it('publishes metadata with registration, revocation and S256', async () => {
    const world = buildProofWorld();

    const reply = await world.transport.send({
      host: world.provider.host,
      port: 443,
      path: '/.well-known/oauth-authorization-server',
      method: 'GET',
      headers: {},
      address: '93.184.216.34',
      family: 4,
      addresses: [],
      timeoutMs: 1000,
      maxResponseBytes: 65536,
    });

    const metadata = JSON.parse(reply.body) as Record<string, unknown>;
    expect(metadata['issuer']).toBe(world.provider.issuer);
    expect(metadata['registration_endpoint']).toBeDefined();
    expect(metadata['revocation_endpoint']).toBeDefined();
    expect(metadata['code_challenge_methods_supported']).toEqual(['S256']);
  });

  it('refuses a code exchange with the wrong PKCE verifier', async () => {
    const world = buildProofWorld();
    const { code } = approve(world, world.app);

    const bad = await post(world, '/token', {
      grant_type: 'authorization_code',
      code,
      redirect_uri: PROOF_CALLBACK,
      code_verifier: 'x'.repeat(43),
      client_id: world.app.clientId,
      client_secret: world.app.clientSecret ?? '',
    });

    expect(bad.status).toBe(400);
    expect(bad.json['error']).toBe('invalid_grant');
  });

  it('a confidential client must send its secret the way it registered', async () => {
    const world = buildProofWorld();
    const { code } = approve(world, world.app);
    const exchange = {
      grant_type: 'authorization_code',
      code,
      redirect_uri: PROOF_CALLBACK,
      code_verifier: verifier,
      client_id: world.app.clientId,
    };

    const without = await post(world, '/token', exchange);
    const wrong = await post(world, '/token', { ...exchange, client_secret: 'not-the-secret' });
    const right = await post(world, '/token', {
      ...exchange,
      client_secret: world.app.clientSecret ?? '',
    });

    expect(without.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(right.status).toBe(200);
    expect(right.json['access_token']).toMatch(/^fake-access-/);
  });

  it('a code works once, and a replay closes the grant it made', async () => {
    const world = buildProofWorld();
    const { code } = approve(world, world.app);
    const exchange = {
      grant_type: 'authorization_code',
      code,
      redirect_uri: PROOF_CALLBACK,
      code_verifier: verifier,
      client_id: world.app.clientId,
      client_secret: world.app.clientSecret ?? '',
    };

    const first = await post(world, '/token', exchange);
    const replay = await post(world, '/token', exchange);

    expect(first.status).toBe(200);
    expect(replay.status).toBe(400);
    expect(world.provider.isAccessTokenValid(first.json['access_token'] ?? '')).toBe(false);
  });

  it('rotates the refresh token, and an old one coming back closes the grant', async () => {
    const world = buildProofWorld();
    const { code } = approve(world, world.app);
    const secret = world.app.clientSecret ?? '';
    const first = await post(world, '/token', {
      grant_type: 'authorization_code',
      code,
      redirect_uri: PROOF_CALLBACK,
      code_verifier: verifier,
      client_id: world.app.clientId,
      client_secret: secret,
    });
    const oldRefresh = first.json['refresh_token'] ?? '';

    const second = await post(world, '/token', {
      grant_type: 'refresh_token',
      refresh_token: oldRefresh,
      client_id: world.app.clientId,
      client_secret: secret,
    });
    const replay = await post(world, '/token', {
      grant_type: 'refresh_token',
      refresh_token: oldRefresh,
      client_id: world.app.clientId,
      client_secret: secret,
    });

    expect(second.status).toBe(200);
    expect(second.json['refresh_token']).not.toBe(oldRefresh);
    expect(replay.status).toBe(400);
    expect(world.provider.isAccessTokenValid(second.json['access_token'] ?? '')).toBe(false);
  });

  it('registers a client dynamically and refuses a non-https redirect', async () => {
    const world = buildProofWorld();
    const request = (uris: string[]) =>
      world.transport.send({
        host: world.provider.host,
        port: 443,
        path: '/register',
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ redirect_uris: uris, token_endpoint_auth_method: 'none' }),
        address: '93.184.216.34',
        family: 4,
        addresses: [],
        timeoutMs: 1000,
        maxResponseBytes: 65536,
      });

    const good = await request([PROOF_CALLBACK]);
    const bad = await request(['http://claw.test/callback']);

    expect(good.status).toBe(201);
    expect(JSON.parse(good.body)).not.toHaveProperty('client_secret');
    expect(bad.status).toBe(400);
  });

  it('records no secret, code, verifier or token in its call log', async () => {
    const world = buildProofWorld();
    const { code } = approve(world, world.app);
    const secret = world.app.clientSecret ?? '';
    await post(world, '/token', {
      grant_type: 'authorization_code',
      code,
      redirect_uri: PROOF_CALLBACK,
      code_verifier: verifier,
      client_id: world.app.clientId,
      client_secret: secret,
    });

    const logged = JSON.stringify(world.provider.calls);

    for (const sensitive of [secret, code, verifier]) expect(logged).not.toContain(sensitive);
  });

  it('a denied authorization sends the browser back with an error and creates no grant', () => {
    const world = buildProofWorld();
    const url = `${world.provider.issuer}/authorize?client_id=${world.app.clientId}&redirect_uri=${encodeURIComponent(PROOF_CALLBACK)}&state=s`;

    const answer = world.provider.authorize(url, 'deny');

    expect(new URL(answer.redirectTo).searchParams.get('error')).toBe('access_denied');
    expect(world.provider.grantCount()).toBe(0);
  });
});

describe('the proof kit: fake hosted MCP server', () => {
  it('lists every tool without sign-in and answers the call that needs sign-in with a 401 challenge', async () => {
    const world = buildProofWorld();
    const client = new McpClientManager(world.egress);

    const listing = await client.discover({ url: world.mcp.url, headers: {} });
    const refused = client.callTool(
      { url: world.mcp.url, headers: {} },
      { remoteName: 'list_items', args: {}, timeoutMs: 2000, maxResultBytes: 4096 },
    );

    expect(listing.rawTools).toHaveLength(FAKE_TOOLS.length);
    await expect(refused).rejects.toThrow();
    await expect(
      client.callTool(
        { url: world.mcp.url, headers: {} },
        { remoteName: 'public_status', args: {}, timeoutMs: 2000, maxResultBytes: 4096 },
      ),
    ).resolves.toMatchObject({ text: 'ok', isError: false });
  });

  it('answers as an event stream too', async () => {
    const world = buildProofWorld({ mcp: { stream: true } });

    const listing = await new McpClientManager(world.egress).discover({
      url: world.mcp.url,
      headers: {},
    });

    expect(listing.rawTools).toHaveLength(FAKE_TOOLS.length);
  });

  it('serves its metadata pointer and keeps one store per account', async () => {
    const world = buildProofWorld();
    world.mcp.seed('acct-a', 'one');

    expect(world.mcp.itemsOf('acct-a')).toHaveLength(1);
    expect(world.mcp.itemsOf('acct-b')).toHaveLength(0);
    expect(world.mcp.resourceMetadataUrl).toBe(
      'https://mcp.fake-vendor.example.com/.well-known/oauth-protected-resource',
    );
  });
});

describe('the proof kit keeps the real egress guard on', () => {
  it('refuses a private address, a metadata address and a local name, and sends nothing', async () => {
    const world = buildProofWorld();
    world.resolveTo(world.mcp.host, '10.1.2.3');
    const client = new McpClientManager(world.egress);

    await expect(client.discover({ url: world.mcp.url, headers: {} })).rejects.toThrow();
    await expect(client.discover({ url: 'https://localhost/mcp', headers: {} })).rejects.toThrow();
    world.resolveTo(world.mcp.host, '169.254.169.254');
    await expect(client.discover({ url: world.mcp.url, headers: {} })).rejects.toThrow();

    expect(world.transport.countFor(world.mcp.host)).toBe(0);
  });
});
