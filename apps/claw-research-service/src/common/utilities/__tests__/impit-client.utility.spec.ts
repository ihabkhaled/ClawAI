import { vi } from 'vitest';

const fetchMock = vi.fn();
const constructorMock = vi.fn();

vi.mock('impit', () => ({
  default: {
    Impit: class {
      fetch = fetchMock;
      constructor(options: unknown) {
        constructorMock(options);
      }
    },
  },
}));

const { ImpersonatingHttpClient } = await import('../impit-client.utility');
const { researchEgressProxy } = await import('../research-egress-proxy.utility');

describe('ImpersonatingHttpClient', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    researchEgressProxy.url = (): Promise<string> => Promise.resolve('http://127.0.0.1:4100');
  });

  it('never builds a client without the pinned proxy', async () => {
    researchEgressProxy.url = (): Promise<string> => Promise.reject(new Error('no proxy'));
    const client = new ImpersonatingHttpClient('chrome');

    await expect(client.get('https://example.com/', 5_000)).rejects.toThrow('no proxy');
    expect(constructorMock).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('builds one Chrome-impersonating client that never follows redirects itself', async () => {
    fetchMock.mockResolvedValue({
      status: 302,
      headers: new Headers({ location: '/next', 'content-type': 'text/html' }),
      body: null,
      decodeBuffer: (bytes: Buffer) => bytes.toString('latin1'),
    });
    const client = new ImpersonatingHttpClient('chrome');

    const first = await client.get('https://example.com/', 5_000);
    await client.get('https://example.com/other', 5_000);

    expect(constructorMock).toHaveBeenCalledTimes(1);
    expect(constructorMock).toHaveBeenCalledWith({
      browser: 'chrome',
      followRedirects: false,
      proxyUrl: 'http://127.0.0.1:4100',
    });
    expect(first.status).toBe(302);
    expect(first.location).toBe('/next');
    expect(first.contentType).toBe('text/html');
    expect(first.decode(Buffer.from('ok'))).toBe('ok');
  });
});
