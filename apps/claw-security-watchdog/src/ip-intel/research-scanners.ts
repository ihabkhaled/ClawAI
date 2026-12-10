import { parseAddress, toLookupAddress } from './ip-address';
import type { ParsedAddress } from './ip-intel.types';

/**
 * Address ranges an internet research scanner publishes as its own. Kept in the code: nothing is looked
 * up at run time. A tag only: it never lowers a severity or hides a finding.
 *
 * Add a vendor only with the page where that vendor publishes the ranges.
 */
export const RESEARCH_SCANNER_RANGES: readonly {
  name: string;
  source: string;
  checkedOn: string;
  ranges: readonly string[];
}[] = [
  {
    name: 'Censys',
    source: 'https://docs.censys.com/docs/opt-out-of-data-collection',
    checkedOn: '2026-12-10',
    ranges: [
      '66.132.148.0/24',
      '66.132.153.0/24',
      '66.132.159.0/24',
      '66.132.172.0/24',
      '66.132.186.0/24',
      '66.132.195.0/24',
      '66.132.224.0/24',
      '162.142.125.0/24',
      '167.94.138.0/24',
      '167.94.145.0/24',
      '167.94.146.0/24',
      '167.248.133.0/24',
      '199.45.154.0/24',
      '199.45.155.0/24',
      '206.168.34.0/24',
      '206.168.35.0/24',
      '2602:80d:1000:b0cc:e::/80',
      '2620:96:e000:b0cc:e::/80',
      '2602:80d:1003::/112',
      '2602:80d:1004::/112',
    ],
  },
];

interface ScannerRange {
  name: string;
  family: ParsedAddress['family'];
  /** The network part, shifted down by the host bits. */
  network: bigint;
  hostBits: bigint;
}

const PARSED: readonly ScannerRange[] = RESEARCH_SCANNER_RANGES.flatMap(({ name, ranges }) =>
  ranges.flatMap((range) => {
    const [base = '', prefix = ''] = range.split('/');
    const address = parseAddress(base);
    if (address === null) return [];
    const hostBits = BigInt((address.family === 4 ? 32 : 128) - Number(prefix));
    return [{ name, family: address.family, network: address.value >> hostBits, hostBits }];
  }),
);

/** The research scanner an address belongs to, or null. */
export function researchScannerOf(text: string): string | null {
  const parsed = parseAddress(text);
  if (parsed === null) return null;
  const { family, value } = toLookupAddress(parsed);
  const found = PARSED.find(
    (range) => range.family === family && value >> range.hostBits === range.network,
  );
  return found?.name ?? null;
}
