import { describe, expect, it } from 'vitest';
import { addressTags } from '../address-tags';
import { parseAddress } from '../ip-address';
import { RESEARCH_SCANNER_RANGES, researchScannerOf } from '../research-scanners';

describe('research scanner ranges', () => {
  it.each([
    '162.142.125.0',
    '162.142.125.255',
    '206.168.35.9',
    '::ffff:167.94.138.1',
    '2602:80d:1003::1',
    '2620:96:e000:b0cc:e::5',
  ])('knows %s', (address) => {
    expect(researchScannerOf(address)).toBe('Censys');
  });

  it.each(['162.142.126.1', '192.0.2.1', '2602:80d:1003::1:0', '2001:db8::1', 'nonsense', ''])(
    'does not know %s',
    (address) => {
      expect(researchScannerOf(address)).toBeNull();
    },
  );

  it('cites a source and holds only well-formed ranges', () => {
    for (const vendor of RESEARCH_SCANNER_RANGES) {
      expect(vendor.source).toMatch(/^https:\/\//);
      for (const range of vendor.ranges) {
        const [base = '', prefix = ''] = range.split('/');
        expect(parseAddress(base)).not.toBeNull();
        expect(Number(prefix)).toBeGreaterThanOrEqual(24);
      }
    }
  });

  it('tags the address', () => {
    const input = { address: '162.142.125.7', location: null, torExits: null, banned: false };
    expect(addressTags(input)).toEqual(['known-scanner']);
  });
});
