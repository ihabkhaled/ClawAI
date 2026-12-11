import http from 'node:http';
import type { AddressInfo } from 'node:net';

import { declaredHost } from '@claw/shared-utilities';

import { connectorResolution } from '../../constants/outbound.constants';
import { httpGet, httpPost } from '../http-client.utility';

/**
 * ADR-245 / TD-047: generate, edit, speech and poll calls go to a base URL an administrator typed
 * into a connector. Real shared guard, real axios, real sockets; only DNS is faked.
 */
const MACHINE = '127.0.0.1';
const NAME = 'connector-base.example.com';

const seen: string[] = [];
let server: http.Server;
let base = '';

beforeAll(async () => {
  server = http.createServer((request, reply) => {
    seen.push(`${request.method ?? ''} ${request.url ?? ''} ${request.headers.host ?? ''}`);
    if (request.url === '/slow') {
      return;
    }
    const status = request.url === '/refused' ? 429 : 200;
    reply.writeHead(status, { 'content-type': 'application/json' });
    reply.end(JSON.stringify(status === 200 ? { ok: true } : { error: { message: 'slow down' } }));
  });
  await new Promise<void>((done) => {
    server.listen(0, MACHINE, () => done());
  });
  base = `http://${NAME}:${String((server.address() as AddressInfo).port)}`;
});

afterAll(() => {
  server.closeAllConnections();
  server.close();
});

beforeEach(() => {
  seen.length = 0;
});

afterEach(() => {
  connectorResolution.resolve = undefined;
});

function resolvesTo(...addresses: string[]): void {
  connectorResolution.resolve = async () => addresses;
}

describe('http-client.utility: calls to a connector base are pinned', () => {
  it('posts to a private base an administrator chose, under its own host name', async () => {
    resolvesTo(MACHINE);

    await expect(
      httpPost(`${base}/images/generations`, {}, undefined, declaredHost(base)),
    ).resolves.toEqual({ ok: true });
    expect(seen).toEqual([`POST /images/generations ${new URL(base).host}`]);
  });

  it('polls through the same checked address', async () => {
    resolvesTo(MACHINE);

    await expect(httpGet(`${base}/videos/1`, undefined, declaredHost(base))).resolves.toEqual({
      ok: true,
    });
  });

  it('refuses a POST to a base that resolves to cloud metadata, sending nothing', async () => {
    resolvesTo('169.254.169.254');

    await expect(
      httpPost(`${base}/images/generations`, {}, undefined, declaredHost(base)),
    ).rejects.toThrow(/metadata/);
    expect(seen).toEqual([]);
  });

  it('refuses a GET to a base that resolves to cloud metadata, sending nothing', async () => {
    resolvesTo('fd00:ec2::254');

    await expect(httpGet(`${base}/videos/1`, undefined, declaredHost(base))).rejects.toThrow(
      /metadata/,
    );
    expect(seen).toEqual([]);
  });

  it('keeps the status and body the failure classifiers read', async () => {
    resolvesTo(MACHINE);

    await expect(
      httpPost(`${base}/refused`, {}, undefined, declaredHost(base)),
    ).rejects.toMatchObject({
      response: { status: 429, data: { error: { message: 'slow down' } } },
    });
  });

  it("keeps the caller's own timeout", async () => {
    resolvesTo(MACHINE);

    await expect(
      httpPost(`${base}/slow`, {}, { timeout: 100 }, declaredHost(base)),
    ).rejects.toMatchObject({ code: 'ECONNABORTED' });
  });

  it("does not let a caller's config replace the pinned agent", async () => {
    resolvesTo(MACHINE);

    await expect(
      httpPost(`${base}/x`, {}, { httpAgent: new http.Agent() }, declaredHost(base)),
    ).resolves.toEqual({ ok: true });
  });
});
