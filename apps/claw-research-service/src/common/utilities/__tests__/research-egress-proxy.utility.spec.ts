import net from 'node:net';
import { type Mock, vi } from 'vitest';

import { AppConfig } from '../../../app/config/app.config';
import { researchEgressProxy, stopResearchEgressProxy } from '../research-egress-proxy.utility';

vi.mock('../../../app/config/app.config', () => ({ AppConfig: { get: vi.fn() } }));

/** The status line a CONNECT through the process's proxy is answered with. */
async function connectStatus(authority: string): Promise<string> {
  const proxy = new URL(await researchEgressProxy.url());
  return new Promise((resolve, reject) => {
    const socket = net.connect(Number(proxy.port), proxy.hostname);
    socket.once('data', (chunk: Buffer) => {
      resolve(chunk.toString('utf8').split(' ')[1] ?? '');
      socket.destroy();
    });
    socket.on('error', reject);
    socket.write(`CONNECT ${authority} HTTP/1.1\r\n\r\n`);
  });
}

describe('researchEgressProxy', () => {
  const appConfigGet = AppConfig.get as Mock;
  let target: net.Server;
  let port = 0;

  beforeAll(async () => {
    target = net.createServer((socket) => socket.on('error', () => socket.destroy()));
    await new Promise<void>((resolve) => target.listen(0, '127.0.0.1', resolve));
    port = (target.address() as net.AddressInfo).port;
  });

  afterAll(async () => {
    await stopResearchEgressProxy();
    target.close();
  });

  beforeEach(() => {
    appConfigGet.mockReturnValue({ RESEARCH_DOMAIN_ALLOWLIST: [] });
  });

  it('is one loopback proxy for the whole process', async () => {
    const first = await researchEgressProxy.url();

    await expect(researchEgressProxy.url()).resolves.toBe(first);
    expect(new URL(first).hostname).toBe('127.0.0.1');
  });

  it.each(['127.0.0.1', 'localhost', '[::1]', 'claw-auth-service', '169.254.169.254'])(
    'refuses %s',
    async (host) => {
      await expect(connectStatus(`${host}:${String(port)}`)).resolves.toBe('403');
    },
  );

  it('lets the operator allow-list make exactly its own host private', async () => {
    appConfigGet.mockReturnValue({ RESEARCH_DOMAIN_ALLOWLIST: ['127.0.0.1'] });

    await expect(connectStatus(`127.0.0.1:${String(port)}`)).resolves.toBe('200');
    await expect(connectStatus('169.254.169.254:80')).resolves.toBe('403');
    await expect(connectStatus('claw-auth-service:80')).resolves.toBe('403');
  });

  it('starts again after it was stopped', async () => {
    await stopResearchEgressProxy();

    await expect(connectStatus(`127.0.0.1:${String(port)}`)).resolves.toBe('403');
  });
});
