import type { PinnedAddress } from '../../types/ip-address.types';
import { followRedirectsSafely } from '../../../modules/fetch/utilities/safe-redirect.utility';
import { hostResolution, resolvePinnedAddress } from '../dns-guard.utility';
import { internalHostOf } from '../internal-target.utility';
import { isNonPublicIp } from '../ip-address.utility';
import { assertSafeOutboundUrl } from '../url-safety.utility';

const BLOCKED_IPV6 = [
  '::',
  '::1',
  '0:0:0:0:0:0:0:1',
  'fc00::1',
  'fd12:3456::1',
  'fe80::1',
  'febf::1',
  'fec0::1',
  'ff02::1',
  '::ffff:127.0.0.1',
  '::ffff:7f00:1',
  '::ffff:10.0.0.1',
  '::127.0.0.1',
  '::8.8.8.8',
  '64:ff9b::7f00:1',
  '64:ff9b:1::808:808',
  '100::1',
  '2001::1',
  '2001:1ff::1',
  '2001:db8::1',
  '2002:7f00:1::',
  '2002:808:808::1',
  '3fff::1',
  '3fff:fff:ffff::1',
  '4000::1',
  '5f00::1',
];

const BLOCKED_IPV4 = [
  '100.64.0.1',
  '192.0.2.1',
  '192.88.99.1',
  '198.19.255.1',
  '198.51.100.7',
  '203.0.113.9',
  '240.0.0.1',
];

const PUBLIC_ADDRESSES = [
  '8.8.8.8',
  '100.63.255.255',
  '100.128.0.1',
  '2606:4700:4700::1111',
  '2001:200::1',
  '3fff:1000::1',
  '::ffff:8.8.8.8',
  '64:ff9b::808:808',
];

const urlFor = (address: string): string =>
  address.includes(':') ? `http://[${address}]/` : `http://${address}/`;

const familyOf = (address: string): 4 | 6 => (address.includes(':') ? 6 : 4);

describe('SSRF blocked ranges (research-service)', () => {
  const original = hostResolution.resolve;
  const answerWith = (address: string): void => {
    hostResolution.resolve = (): Promise<PinnedAddress[]> =>
      Promise.resolve([{ address, family: familyOf(address) }]);
  };

  afterEach(() => {
    hostResolution.resolve = original;
  });

  describe.each([...BLOCKED_IPV6, ...BLOCKED_IPV4])('%s', (address) => {
    it('is not a public address', () => {
      expect(isNonPublicIp(address)).toBe(true);
    });

    it('is refused as a literal URL host', () => {
      expect(() => assertSafeOutboundUrl(urlFor(address))).toThrow();
    });

    it('is refused when a name resolves to it', async () => {
      answerWith(address);

      await expect(
        resolvePinnedAddress('rebind.example.com', { allowPrivate: false }),
      ).rejects.toThrow();
    });

    it('is never requested when a redirect points at it', async () => {
      answerWith('93.184.216.34');
      const send = vi.fn().mockResolvedValue({
        status: 302,
        location: urlFor(address),
        response: null,
      });

      await expect(
        followRedirectsSafely('https://example.com/', send, { maxRedirects: 1, allowlist: [] }),
      ).rejects.toThrow(/private\/loopback/u);
      expect(send).toHaveBeenCalledTimes(1);
    });
  });

  it.each(PUBLIC_ADDRESSES)('still allows the public address %s', (address) => {
    expect(isNonPublicIp(address)).toBe(false);
    expect(() => assertSafeOutboundUrl(urlFor(address))).not.toThrow();
  });

  it.each([
    'http://localhost./',
    'http://vault.internal./',
    'http://printer.local./',
    'http://[0:0:0:0:0:0:0:1]/',
    'http://[0000:0000:0000:0000:0000:FFFF:7F00:0001]/',
    'http://2130706433./',
  ])('refuses the spelling %s', (url) => {
    expect(() => assertSafeOutboundUrl(url)).toThrow();
  });

  it.each([
    'http://[::ffff:169.254.169.254]/',
    'http://[::ffff:a9fe:a9fe]/',
    'http://[::a9fe:a9fe]/',
    'http://[64:ff9b::a9fe:a9fe]/',
    'http://[2002:a9fe:a9fe::]/',
    'http://[fd00:ec2::254]/',
    'http://[::ffff:100.100.100.200]/',
    'http://metadata.google.internal./',
  ])('refuses metadata %s even when private hosts are allowed', (url) => {
    expect(() => assertSafeOutboundUrl(url, { allowPrivateHosts: true })).toThrow(/metadata/u);
  });

  it('keeps the operator allowlist able to reach a private address', async () => {
    expect(() =>
      assertSafeOutboundUrl('http://10.0.0.5/', { allowPrivateHosts: true }),
    ).not.toThrow();
    await expect(resolvePinnedAddress('[fd12::1]', { allowPrivate: true })).resolves.toEqual({
      address: 'fd12::1',
      family: 6,
    });
  });

  it.each(['http://[2002:808:808::1]/', 'http://[3fff::1]/', 'http://[::8.8.8.8]/'])(
    'reports %s as an internal probe',
    async (url) => {
      await expect(internalHostOf(url)).resolves.not.toBeNull();
    },
  );
});
