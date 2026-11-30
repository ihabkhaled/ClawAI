import { parseLegacyIpv4, parseStrictIpv4 } from '../utilities/parse-ipv4.utility';
import { parseIpv6 } from '../utilities/parse-ipv6.utility';
import { isPublicIpAddress } from '../utilities/is-public-ip-address.utility';

describe('parseStrictIpv4', () => {
  it('reads four canonical octets', () => {
    expect(parseStrictIpv4('93.184.216.34')).toEqual([93, 184, 216, 34]);
    expect(parseStrictIpv4('0.0.0.0')).toEqual([0, 0, 0, 0]);
  });

  it.each([
    '1.2.3',
    '1.2.3.4.5',
    '256.1.1.1',
    '01.2.3.4',
    '1.2.3.04',
    '0x7f.0.0.1',
    '1.2.3.',
    '',
    '1..2.3',
    ' 1.2.3.4',
    '1.2.3.4 ',
    '-1.2.3.4',
    'a.b.c.d',
    '2130706433',
  ])('refuses %j', (text) => {
    expect(parseStrictIpv4(text)).toBeNull();
  });
});

describe('parseLegacyIpv4 (inet_aton forms)', () => {
  it.each([
    ['2130706433', [127, 0, 0, 1]],
    ['017700000001', [127, 0, 0, 1]],
    ['0x7f000001', [127, 0, 0, 1]],
    ['0x7f.1', [127, 0, 0, 1]],
    ['127.1', [127, 0, 0, 1]],
    ['0177.0.0.1', [127, 0, 0, 1]],
    ['0x7f.0x0.0x0.0x1', [127, 0, 0, 1]],
    ['127.0.1', [127, 0, 0, 1]],
    ['127.0.256', [127, 0, 1, 0]],
    ['0', [0, 0, 0, 0]],
    ['0x', [0, 0, 0, 0]],
    ['4294967295', [255, 255, 255, 255]],
    ['10.0.0.1', [10, 0, 0, 1]],
    ['169.254.43518', [169, 254, 169, 254]],
  ])('reads %s as %j', (text, bytes) => {
    expect(parseLegacyIpv4(text)).toEqual(bytes);
  });

  it.each([
    '4294967296',
    '256.1.1.1',
    '08',
    '0x1g',
    '1.2.3.4.5',
    '',
    'localhost',
    '1.-2',
    '1e3',
    '99999999999999',
  ])('does not read %j as an address', (text) => {
    expect(parseLegacyIpv4(text)).toBeNull();
  });
});

describe('parseIpv6', () => {
  it.each([
    ['::', [0, 0, 0, 0, 0, 0, 0, 0]],
    ['::1', [0, 0, 0, 0, 0, 0, 0, 1]],
    ['2001:db8::8:800:200c:417a', [0x2001, 0xdb8, 0, 0, 8, 0x800, 0x200c, 0x417a]],
    ['1:2:3:4:5:6:7:8', [1, 2, 3, 4, 5, 6, 7, 8]],
    ['[::1]', [0, 0, 0, 0, 0, 0, 0, 1]],
    ['::ffff:1.2.3.4', [0, 0, 0, 0, 0, 0xffff, 0x0102, 0x0304]],
    ['64:ff9b::7f00:1', [0x64, 0xff9b, 0, 0, 0, 0, 0x7f00, 1]],
    ['FE80::1', [0xfe80, 0, 0, 0, 0, 0, 0, 1]],
  ])('reads %s', (text, groups) => {
    expect(parseIpv6(text)).toEqual(groups);
  });

  it.each([
    '',
    'localhost',
    '1.2.3.4',
    ':::',
    '1::2::3',
    '12345::1',
    '1:2:3:4:5:6:7',
    '1:2:3:4:5:6:7:8:9',
    'fe80::1%eth0',
    'g::1',
    '::ffff:1.2.3',
    '::ffff:999.1.1.1',
    '1:2:3:4:5:6:7::8',
  ])('refuses %j', (text) => {
    expect(parseIpv6(text)).toBeNull();
  });
});

describe('isPublicIpAddress', () => {
  it.each([
    '1.1.1.1',
    '8.8.8.8',
    '93.184.216.34',
    '172.15.255.255',
    '172.32.0.1',
    '100.63.255.255',
    '100.128.0.1',
    '169.253.0.1',
    '192.0.1.1',
    '192.167.0.1',
    '198.17.255.255',
    '198.20.0.1',
    '223.255.255.255',
    '2606:4700:4700::1111',
    '2001:4860:4860::8888',
    '2a00:1450:4001:81b::200e',
    '::ffff:8.8.8.8',
    '64:ff9b::808:808',
  ])('treats %s as public', (address) => {
    expect(isPublicIpAddress(address)).toBe(true);
  });

  it.each([
    '0.0.0.0',
    '0.1.2.3',
    '10.0.0.1',
    '10.255.255.255',
    '100.64.0.0',
    '100.127.255.255',
    '127.0.0.1',
    '127.255.255.255',
    '169.254.0.1',
    '169.254.169.254',
    '172.16.0.0',
    '172.31.255.255',
    '192.0.0.1',
    '192.0.2.1',
    '192.88.99.1',
    '192.168.0.1',
    '192.168.255.255',
    '198.18.0.0',
    '198.19.255.255',
    '198.51.100.1',
    '203.0.113.1',
    '224.0.0.1',
    '239.255.255.255',
    '240.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '::2',
    '::8.8.8.8',
    '::ffff:127.0.0.1',
    '::ffff:10.1.2.3',
    '::ffff:169.254.169.254',
    '::ffff:0:0',
    '64:ff9b::7f00:1',
    '64:ff9b::a9fe:a9fe',
    '64:ff9b:1::1',
    '2002:7f00:1::',
    '2002:a00:1::1',
    // 6to4 is refused whole, a public embedded IPv4 included.
    '2002:808:808::1',
    '2001::1',
    '2001:0:4136:e378:8000:63bf:3fff:fdd2',
    '2001:1::1',
    '2001:db8::1',
    '3fff::1',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    'febf::1',
    'fec0::1',
    'ff02::1',
    '0100::1',
    '1::1',
    '5f00::1',
    'fd00:ec2::254',
  ])('treats %s as NOT public', (address) => {
    expect(isPublicIpAddress(address)).toBe(false);
  });

  it.each([
    '',
    'localhost',
    'example.com',
    '2130706433',
    '0x7f000001',
    '017700000001',
    '127.1',
    '1.2.3',
    'fe80::1%eth0',
    '[::1]x',
    'not-an-ip',
    ' 1.1.1.1',
    '1.1.1.1 ',
  ])('fails closed for the non-canonical form %j', (address) => {
    expect(isPublicIpAddress(address)).toBe(false);
  });
});
