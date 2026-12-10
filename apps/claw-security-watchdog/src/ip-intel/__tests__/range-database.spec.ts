import { describe, expect, it } from 'vitest';

import { addressTags, parseTorExitList } from '../address-tags';
import { canonicalAddress, parseAddress } from '../ip-address';
import { findLocation, parseRangeDatabase } from '../range-database';

const TSV = [
  '198.51.100.0\t198.51.100.255\t64501\tDE\tHETZNER-AS',
  '192.0.2.0\t192.0.2.127\t64500\tUS\tEXAMPLE-NET - Example, Inc.',
  '203.0.113.0\t203.0.113.255\t0\tNone\tNot routed',
  '2001:db8::\t2001:db8:0:ffff:ffff:ffff:ffff:ffff\t64502\tNL\tCENSYS-ARIN-01',
  'garbage line',
  '',
].join('\n');

async function lookup(text: string, source = TSV): Promise<unknown> {
  const database = await parseRangeDatabase(source);
  const address = parseAddress(text);
  if (database === null || address === null) throw new Error('bad fixture');
  return findLocation(database, address);
}

describe('offline range database', () => {
  it('finds IPv4 at both edges of a range, whatever order the file is in', async () => {
    const expected = { country: 'US', asn: 64500, organisation: 'EXAMPLE-NET - Example, Inc.' };
    expect(await lookup('192.0.2.0')).toEqual(expected);
    expect(await lookup('192.0.2.127')).toEqual(expected);
    expect(await lookup('198.51.100.7')).toMatchObject({ asn: 64501 });
  });

  it('answers null outside every range and for a range nobody announces', async () => {
    expect(await lookup('192.0.2.128')).toBeNull();
    expect(await lookup('1.1.1.1')).toBeNull();
    expect(await lookup('255.255.255.255')).toBeNull();
    expect(await lookup('203.0.113.9')).toBeNull();
  });

  it('finds IPv6 in any spelling, and IPv4-mapped IPv6 as IPv4', async () => {
    expect(await lookup('2001:db8::1')).toMatchObject({ asn: 64502, country: 'NL' });
    expect(await lookup('2001:0DB8:0000:0000:0000:0000:192.0.2.1')).toMatchObject({ asn: 64502 });
    expect(await lookup('::ffff:192.0.2.5')).toMatchObject({ asn: 64500 });
    expect(await lookup('2001:db9::1')).toBeNull();
    expect(await lookup('::')).toBeNull();
  });

  it('reads comma separated and quoted lines, keeping commas in the description', async () => {
    const csv = '"192.0.2.0","192.0.2.255","64500","US","Example, Inc."\r\n';
    expect(await lookup('192.0.2.1', csv)).toEqual({
      country: 'US',
      asn: 64500,
      organisation: 'Example, Inc.',
    });
  });

  it.each([
    '',
    'not a database\n',
    '192.0.2.9\t192.0.2.1\t1\tUS\tbackwards\n',
    '192.0.2.1\t2001:db8::1\t1\tUS\tmixed families\n',
  ])('calls %j broken', async (text) => {
    expect(await parseRangeDatabase(text)).toBeNull();
  });

  it('refuses a cut-off file, and one that is mostly junk', async () => {
    expect(await parseRangeDatabase(TSV.slice(0, TSV.indexOf('CENSYS') + 3))).toBeNull();
    expect(await parseRangeDatabase(`${TSV}${'junk\n'.repeat(10)}`)).toBeNull();
  });

  it('skips a huge line of commas without splitting it', async () => {
    const database = await parseRangeDatabase(`${TSV}${','.repeat(20_000_000)}\n`);
    expect(database?.[4]).toHaveLength(3);
  });

  it('lets other work run while it parses a large file', async () => {
    const seen = { ticks: 0, done: false };
    const tick = (): void => {
      if (seen.done) return;
      seen.ticks += 1;
      setImmediate(tick);
    };
    setImmediate(tick);
    await parseRangeDatabase('192.0.2.0\t192.0.2.1\t1\tUS\tx\n'.repeat(20_000));
    seen.done = true;
    expect(seen.ticks).toBeGreaterThanOrEqual(5);
  });
});

describe('address parsing', () => {
  it.each(['', 'localhost', '192.0.2.256', '192.0.2.1 ', 'fe80::1%eth0', '[::1]', '1::2::3'])(
    'refuses %j',
    (text) => {
      expect(parseAddress(text)).toBeNull();
    },
  );

  it('compresses IPv6 and leaves IPv4 alone', () => {
    expect(canonicalAddress('2001:0DB8:0:0:0:0:0:1')).toBe('2001:db8::1');
    expect(canonicalAddress('192.0.2.1')).toBe('192.0.2.1');
  });
});

describe('tags', () => {
  const tags = (organisation: string | null): string[] =>
    addressTags({
      address: '192.0.2.1',
      location: { country: null, asn: 1, organisation },
      torExits: null,
      banned: false,
    });

  it('names cloud providers by whole word only', () => {
    expect(tags('AMAZON-02')).toEqual(['cloud-provider']);
    expect(tags('OVH OVH SAS')).toEqual(['cloud-provider']);
    expect(tags('MOVHOST-NET')).toEqual([]);
    expect(tags(null)).toEqual([]);
  });

  it('names published research scanners', () => {
    expect(tags('CENSYS-ARIN-01')).toEqual(['known-scanner']);
    expect(tags('SHADOWSERVER-AS')).toEqual(['known-scanner']);
  });

  it('matches Tor exits by canonical address and combines with a past ban', () => {
    const torExits = parseTorExitList('# list\n2001:0db8:0::1\r\n192.0.2.9\nnonsense\n');
    expect(addressTags({ address: '2001:db8::1', location: null, torExits, banned: true })).toEqual(
      ['tor-exit', 'previously-banned'],
    );
    expect(parseTorExitList('nothing here')).toBeNull();
  });
});
