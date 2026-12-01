import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { type Mock, vi } from 'vitest';
import { declaredHost, resetInternalHostAllowlist } from '@claw/shared-utilities';

import { VideoFailureCode } from '../../../../common/enums';
import {
  geminiVeoClient,
  xaiVideoClient,
} from '../../../video-generation/constants/video-provider-clients.constants';
import { toVideoProviderException } from '../../../video-generation/utilities/video-provider-error.utility';
import { providerMediaResolution } from '../../constants/provider-media-download.constants';
import { downloadProviderMedia } from '../provider-media-download.utility';
import { providerImageDownloadHosts } from '../provider-image-download.utility';

/**
 * ADR-245: a media link in a provider's answer is not a host anybody configured. The real
 * pinned client, real loopback servers, a fake resolver.
 */
const APPROVED = '127.0.0.1';
const UNCHECKED = '127.0.0.2';

const hits: string[] = [];
let approved: http.Server;
let unchecked: http.Server;
let port = 0;

function server(machine: string): http.Server {
  return http.createServer((request, reply) => {
    hits.push(`${machine} ${request.url ?? ''} key=${String(request.headers['x-goog-api-key'])}`);
    if (request.url === '/moved') {
      reply.writeHead(302, { location: `http://${UNCHECKED}:${String(port)}/stolen` });
      reply.end();
      return;
    }
    if (request.url === '/broken') {
      reply.writeHead(503, { 'content-type': 'text/plain' });
      reply.end('busy');
      return;
    }
    if (request.url === '/slow') return;
    if (request.url === '/stall') {
      reply.writeHead(200, { 'content-length': '100' });
      reply.write('partial');
      return;
    }
    if (request.url === '/big') {
      reply.writeHead(200);
      reply.end(Buffer.alloc(2_000));
      return;
    }
    reply.writeHead(200, { 'content-type': 'video/mp4' });
    reply.end(Buffer.from([1, 2, 3]));
  });
}

describe('downloadProviderMedia', () => {
  const original = providerMediaResolution.resolve;
  let resolve: Mock<(host: string) => Promise<string[]>>;

  beforeAll(async () => {
    approved = server(APPROVED);
    unchecked = server(UNCHECKED);
    await new Promise<void>((done) => approved.listen(0, APPROVED, done));
    port = (approved.address() as AddressInfo).port;
    await new Promise<void>((done) => unchecked.listen(port, UNCHECKED, done));
  });

  afterAll(() => {
    for (const target of [approved, unchecked]) {
      target.closeAllConnections();
      target.close();
    }
  });

  beforeEach(() => {
    hits.length = 0;
    resolve = vi.fn<(host: string) => Promise<string[]>>().mockResolvedValue([APPROVED]);
    providerMediaResolution.resolve = resolve;
    resetInternalHostAllowlist();
  });

  afterEach(() => {
    providerMediaResolution.resolve = original;
  });

  const link = (path: string, host = 'media.example.com'): string =>
    `http://${host}:${String(port)}${path}`;
  const publicOnly = (url: string) => ({
    allowedHosts: providerImageDownloadHosts(url),
    allowPrivate: false,
    timeoutMs: 2_000,
  });
  /** A veo base an administrator pointed at their own private proxy. */
  const ownBase = (url: string) => ({
    allowedHosts: declaredHost(url),
    allowPrivate: true,
    timeoutMs: 2_000,
    headers: { 'x-goog-api-key': 'g-key' },
  });

  it.each(['10.0.0.5', APPROVED, '::1', '::ffff:127.0.0.1', '100.64.1.1', '169.254.169.254'])(
    'never downloads a public-looking link that resolves to %s',
    async (answer) => {
      resolve.mockResolvedValue([answer]);
      const url = link('/clip.mp4');

      await expect(downloadProviderMedia(url, publicOnly(url))).rejects.toThrow(
        /private or reserved|metadata/u,
      );
      expect(hits).toHaveLength(0);
    },
  );

  it('connects to the checked address whatever DNS says next', async () => {
    resolve.mockResolvedValueOnce([APPROVED]).mockResolvedValue([UNCHECKED]);
    const url = link('/clip.mp4', 'veo.corp.test');

    await expect(downloadProviderMedia(url, ownBase(url))).resolves.toEqual(Buffer.from([1, 2, 3]));
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(hits).toEqual([`${APPROVED} /clip.mp4 key=g-key`]);
  });

  it('refuses a redirect, so the key never travels', async () => {
    const url = link('/moved');

    await expect(downloadProviderMedia(url, ownBase(url))).rejects.toThrow(/redirect/u);
    expect(hits).toHaveLength(1);
  });

  it('keeps the provider status on a failed download', async () => {
    const url = link('/broken');
    const error: unknown = await downloadProviderMedia(url, ownBase(url)).catch(
      (thrown: unknown) => thrown,
    );

    expect(error).toMatchObject({ response: { status: 503 } });
    expect(toVideoProviderException(error, 'Gemini').code).toBe(
      VideoFailureCode.PROVIDER_UNAVAILABLE,
    );
  });

  it('reads a timeout as an unavailable provider', async () => {
    const url = link('/slow');
    const error: unknown = await downloadProviderMedia(url, {
      ...ownBase(url),
      timeoutMs: 40,
    }).catch((thrown: unknown) => thrown);

    expect(toVideoProviderException(error, 'Gemini').code).toBe(
      VideoFailureCode.PROVIDER_UNAVAILABLE,
    );
  });

  it('reads a deadline that passes mid-body as a timeout too', async () => {
    const url = link('/stall');

    await expect(
      downloadProviderMedia(url, { ...ownBase(url), timeoutMs: 300 }),
    ).rejects.toMatchObject({ code: 'ECONNABORTED' });
  });

  it('reads a link whose host does not resolve as an unavailable provider', async () => {
    resolve.mockRejectedValue(new Error('ENOTFOUND'));
    const url = link('/clip.mp4');
    const error: unknown = await downloadProviderMedia(url, ownBase(url)).catch(
      (thrown: unknown) => thrown,
    );

    expect(error).toMatchObject({ code: 'ENOTFOUND' });
    expect(toVideoProviderException(error, 'Gemini').code).toBe(
      VideoFailureCode.PROVIDER_UNAVAILABLE,
    );
  });

  it('stops at the size limit', async () => {
    const url = link('/big');

    await expect(downloadProviderMedia(url, { ...ownBase(url), maxBytes: 100 })).rejects.toThrow(
      /larger than/u,
    );
  });

  it('the xAI download is public only', async () => {
    await expect(
      xaiVideoClient.download(
        { baseUrl: 'https://api.x.ai/v1', apiKey: 'k' },
        'https://v.example.com/a.mp4',
      ),
    ).rejects.toThrow(/private or reserved/u);
    expect(resolve).toHaveBeenCalledWith('v.example.com');
  });

  it("the Veo download may be private only on the connector's own base host", async () => {
    const config = {
      baseUrl: `http://veo-proxy.corp.test:${String(port)}/v1beta`,
      apiKey: 'g-key',
    };

    await expect(
      geminiVeoClient.download(config, link('/clip.mp4', 'veo-proxy.corp.test')),
    ).resolves.toEqual(Buffer.from([1, 2, 3]));
    expect(hits).toHaveLength(1);

    // A link on another host the deployment knows: allowed by name, refused by address.
    vi.stubEnv('FILE_SERVICE_URL', link('', 'claw-file-service.corp.test'));
    resetInternalHostAllowlist();
    await expect(
      geminiVeoClient.download(config, link('/clip.mp4', 'claw-file-service.corp.test')),
    ).rejects.toThrow(/private or reserved/u);
    expect(hits).toHaveLength(1);
    vi.unstubAllEnvs();
  });
});
