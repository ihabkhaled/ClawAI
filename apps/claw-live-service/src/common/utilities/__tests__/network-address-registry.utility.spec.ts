import { isPublicIpAddress } from '../network-address.utility';

// The shared SSRF address rule (Live's HLS guard, the source checks and the egress proxy) against
// the IANA special-purpose registries (read 2026-11-29).
describe('shared public address rule', () => {
  it.each([
    ['unspecified', '::'],
    ['loopback', '::1'],
    ['IPv4-compatible loopback', '::7f00:1'],
    ['IPv4-compatible public tail', '::808:808'],
    ['IPv4-mapped loopback', '::ffff:127.0.0.1'],
    ['IPv4-mapped public', '::ffff:8.8.8.8'],
    ['IPv4-translated', '::ffff:0:7f00:1'],
    ['NAT64 well-known', '64:ff9b::7f00:1'],
    ['NAT64 local use', '64:ff9b:1::a00:1'],
    ['NAT64 local use, last block', '64:ff9b:1:ffff:ffff:ffff:ffff:ffff'],
    ['discard only', '100::1'],
    ['dummy prefix', '100:0:0:1::1'],
    ['Teredo', '2001:0:4137:9e76::1'],
    ['IETF protocol assignments', '2001:1::1'],
    ['benchmarking', '2001:2::1'],
    ['ORCHID', '2001:10::1'],
    ['top of 2001::/23', '2001:1ff:ffff::1'],
    ['documentation', '2001:db8::1'],
    ['6to4 of loopback', '2002:7f00:1::'],
    ['6to4 of a public address', '2002:808:808::1'],
    ['documentation 2024', '3fff::1'],
    ['top of 3fff::/20', '3fff:fff:ffff::1'],
    ['SRv6 SIDs', '5f00::1'],
    ['unassigned space', '4000::1'],
    ['unique local', 'fc00::1'],
    ['unique local fd', 'fd12:3456::1'],
    ['link local', 'fe80::1'],
    ['link local with a zone', 'fe80::1%eth0'],
    ['site local', 'fec0::1'],
    ['multicast', 'ff02::1'],
    ['bracketed site local', '[fec0::1]'],
    ['deprecated 6to4 relay anycast (IPv4)', '192.88.99.1'],
  ])('refuses %s (%s)', (_name, address) => {
    expect(isPublicIpAddress(address)).toBe(false);
  });

  it.each([
    '2001:4860:4860::8888',
    '2001:200::1',
    '2001:4200::1',
    '2003::1',
    '2400:cb00::1',
    '2600:1f18::1',
    '2606:4700:4700::1111',
    '2620:4f:8000::1',
    '2a00:1450:4007:80e::200e',
    '2c0f:fb50::1',
    '3ffd:ffff::1',
    '3fff:1000::1',
    '[2606:4700::1111]',
    '8.8.8.8',
    '192.88.98.1',
    '192.88.100.1',
    '192.31.196.1',
  ])('still allows the public address %s', (address) => {
    expect(isPublicIpAddress(address)).toBe(true);
  });
});
