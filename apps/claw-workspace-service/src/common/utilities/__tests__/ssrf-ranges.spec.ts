import { internalHostOf } from '../internal-host.utility';
import { guardedDownloadFetch } from '../guarded-fetch.utility';
import { downloadHopResolution } from '../download-hop-resolution.utility';
import { assertSafeOutboundUrl, isPrivateOrLoopbackHost } from '../url-safety.utility';

const BLOCKED_ADDRESSES = [
  '::',
  '::1',
  '0:0:0:0:0:0:0:1',
  'fc00::1',
  'fd12:3456::1',
  'fe80::1',
  'fec0::1',
  'ff02::1',
  '::ffff:127.0.0.1',
  '::ffff:7f00:1',
  '::127.0.0.1',
  '::8.8.8.8',
  '64:ff9b::7f00:1',
  '64:ff9b:1::808:808',
  '100::1',
  '2001::1',
  '2001:db8::1',
  '2002:7f00:1::',
  '2002:808:808::1',
  '3fff::1',
  '5f00::1',
  '100.64.0.1',
  '192.0.2.1',
  '198.19.0.1',
  '224.0.0.1',
];

const urlFor = (address: string): string =>
  address.includes(':') ? `https://[${address}]/f` : `https://${address}/f`;

describe('SSRF blocked ranges (workspace-service)', () => {
  it.each(BLOCKED_ADDRESSES)('refuses the literal URL host %s', (address) => {
    expect(() => assertSafeOutboundUrl(urlFor(address))).toThrow(/private\/loopback|metadata/u);
    expect(isPrivateOrLoopbackHost(new URL(urlFor(address)).hostname)).toBe(true);
  });

  it.each([
    'https://localhost./',
    'https://app.localhost/',
    'https://claw-auth-service/',
    'https://vault.internal/',
    'https://vault.internal./',
    'https://printer.local/',
    'https://metadata.google.internal/',
    'https://[0:0:0:0:0:ffff:127.0.0.1]/',
    'https://0x7f.1/',
  ])('refuses the spelling %s', (url) => {
    expect(() => assertSafeOutboundUrl(url)).toThrow();
  });

  it.each(['https://8.8.8.8/', 'https://[2606:4700:4700::1111]/', 'https://api.github.com/'])(
    'still allows the public URL %s',
    (url) => {
      expect(() => assertSafeOutboundUrl(url)).not.toThrow();
    },
  );

  it.each([
    'http://[::ffff:169.254.169.254]/',
    'http://[::ffff:a9fe:a9fe]/',
    'http://[::a9fe:a9fe]/',
    'http://[64:ff9b::a9fe:a9fe]/',
    'http://[2002:a9fe:a9fe::]/',
    'http://[fd00:ec2::254]/',
    'http://100.100.100.200/',
    'http://192.0.0.192/',
    'http://[::ffff:100.100.100.200]/',
    'http://metadata.google.internal/',
    'http://metadata.goog./',
  ])('refuses metadata %s even for a self-hosted base URL', (url) => {
    expect(() => assertSafeOutboundUrl(url, { allowPrivateHosts: true })).toThrow(/metadata/u);
  });

  it.each([
    'http://gitlab.corp.local/api/v4',
    'http://gitlab:8929/api/v4',
    'http://localhost:8929/',
    'http://127.0.0.1:8929/',
    'http://10.0.0.5/',
    'http://100.64.0.5/',
    'http://192.168.1.20/',
    'http://[::1]:8929/',
    'http://[fd12::5]/',
  ])('keeps a self-hosted base URL %s allowed', (url) => {
    expect(() => assertSafeOutboundUrl(url, { allowPrivateHosts: true })).not.toThrow();
  });

  it.each(['http://[fec0::1]/', 'http://[2002:7f00:1::]/', 'http://[::8.8.8.8]/'])(
    'classifies %s as an internal probe',
    (url) => {
      expect(internalHostOf(url)).not.toBeNull();
    },
  );
});

describe('guardedDownloadFetch redirect hop', () => {
  const GRAPH = 'https://graph.microsoft.com/v1.0';
  const original = downloadHopResolution.resolve;
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    downloadHopResolution.resolve = () => Promise.resolve(['93.184.216.34']);
  });

  afterEach(() => {
    downloadHopResolution.resolve = original;
    vi.unstubAllGlobals();
  });

  const redirectTo = (location: string): void => {
    fetchMock
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location } }))
      .mockResolvedValue(new Response('bytes'));
  };

  const download = (): Promise<Response> => guardedDownloadFetch(GRAPH, `${GRAPH}/content`);

  it.each([
    'https://claw-auth-service/f',
    'https://vault.internal/f',
    'https://metadata.google.internal/f',
    'https://localhost./f',
  ])('never follows a redirect to %s', async (location) => {
    redirectTo(location);

    await expect(download()).rejects.toThrow(/download redirect refused/u);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each(BLOCKED_ADDRESSES)(
    'never follows a redirect to a name resolving to %s',
    async (address) => {
      downloadHopResolution.resolve = () => Promise.resolve(['93.184.216.34', address]);
      redirectTo('https://rebind.example.com/f');

      await expect(download()).rejects.toThrow(/download redirect refused/u);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    },
  );

  it('follows a redirect to a name resolving only to public addresses', async () => {
    redirectTo('https://contoso-my.sharepoint.com/f');

    await expect(download()).resolves.toBeInstanceOf(Response);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('refuses a redirect whose name resolves to nothing', async () => {
    downloadHopResolution.resolve = () => Promise.resolve([]);
    redirectTo('https://nowhere.example.com/f');

    await expect(download()).rejects.toThrow(/download redirect refused/u);
  });
});
