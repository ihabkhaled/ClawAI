/* eslint-disable security/detect-non-literal-fs-filename -- reads a file of this repository. */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  createOwnAddressReader,
  isInRanges,
  isNonPublicAddress,
  parseCrawlerRanges,
} from '../protected-addresses';

describe('isNonPublicAddress', () => {
  it.each([
    '127.0.0.1',
    '10.0.0.7',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.10.10',
    '100.64.0.1',
    '0.0.0.0',
    '203.0.113.5',
    '224.0.0.1',
    '255.255.255.255',
    '::1',
    '::',
    'fe80::1',
    'fd12:3456::1',
    'ff02::1',
    '2001:db8::1',
    '::ffff:127.0.0.1',
    '::ffff:172.18.0.2',
    'not an address',
    '',
  ])('protects %s', (address) => {
    expect(isNonPublicAddress(address)).toBe(true);
  });

  it.each(['11.22.33.44', '8.8.8.8', '172.32.0.1', '2a00:1450:4001::1', '::ffff:11.22.33.44'])(
    'lets %s be blocked',
    (address) => {
      expect(isNonPublicAddress(address)).toBe(false);
    },
  );
});

describe('verified crawler ranges', () => {
  const committed = readFileSync(
    path.resolve(__dirname, '../../../../../infra/nginx/verified-crawlers/ranges.conf'),
    'utf8',
  );

  it('reads the file nginx includes, IPv4 and IPv6', () => {
    const ranges = parseCrawlerRanges(committed) ?? [];
    expect(ranges.length).toBeGreaterThan(100);
    expect(isInRanges('66.249.66.1', ranges)).toBe(true);
    expect(isInRanges('11.22.33.44', ranges)).toBe(false);
  });

  it('is null (so nothing is blocked) when the file lists nothing', () => {
    expect(parseCrawlerRanges('# generated\n\n')).toBeNull();
    expect(parseCrawlerRanges('<html>error</html>')).toBeNull();
  });
});

describe('createOwnAddressReader', () => {
  it('includes what the monitored domains resolve to and survives a failed lookup', async () => {
    const read = createOwnAddressReader(['a.example', 'b.example'], async (domain) => {
      if (domain === 'b.example') throw new Error('no DNS');
      return ['11.0.0.1', '2A00:1450:4001:0:0:0:0:1'];
    });
    const own = await read();
    expect(own.has('11.0.0.1')).toBe(true);
    expect(own.has('2a00:1450:4001::1')).toBe(true);
  });
});
