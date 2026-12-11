import { lookup } from 'node:dns/promises';
import { networkInterfaces } from 'node:os';

import { canonicalAddress, parseAddress, toLookupAddress } from '../ip-intel/ip-address';
import type { ParsedAddress } from '../ip-intel/ip-intel.types';

export interface AddressRange {
  family: 4 | 6;
  /** The network bits, shifted down: an address is inside when its own shifted value is equal. */
  network: bigint;
  shift: bigint;
}

/** A CIDR block, or null when the text is not one. */
export function parseRange(text: string): AddressRange | null {
  const [base = '', length] = text.split('/');
  const address = parseAddress(base);
  if (address === null || length === undefined || !/^\d{1,3}$/u.test(length)) return null;
  const bits = address.family === 4 ? 32 : 128;
  const prefix = Number(length);
  if (prefix > bits) return null;
  const shift = BigInt(bits - prefix);
  return { family: address.family === 4 ? 4 : 6, network: address.value >> shift, shift };
}

function rangeContains(range: AddressRange, address: ParsedAddress): boolean {
  return range.family === address.family && address.value >> range.shift === range.network;
}

export function isInRanges(address: string, ranges: readonly AddressRange[]): boolean {
  const parsed = parseAddress(address);
  if (parsed === null) return false;
  const effective = toLookupAddress(parsed);
  return ranges.some((range) => rangeContains(range, effective));
}

/** Loopback, private, link-local, carrier NAT, documentation, multicast and reserved space. */
const NEVER_BLOCK_CIDRS: readonly string[] = [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.0.0.0/24',
  '192.0.2.0/24',
  '192.88.99.0/24',
  '192.168.0.0/16',
  '198.18.0.0/15',
  '198.51.100.0/24',
  '203.0.113.0/24',
  '224.0.0.0/4',
  '240.0.0.0/4',
];

const NEVER_BLOCK_RANGES: readonly AddressRange[] = NEVER_BLOCK_CIDRS.map(parseRange).filter(
  (range): range is AddressRange => range !== null,
);

/** IPv6 outside the global unicast block (2000::/3) is local, multicast or reserved. */
const GLOBAL_UNICAST_V6 = parseRange('2000::/3');
const DOCUMENTATION_V6 = parseRange('2001:db8::/32');

/** True for anything that is not a plain public address. Unreadable text counts as protected. */
export function isNonPublicAddress(address: string): boolean {
  const parsed = parseAddress(address);
  if (parsed === null) return true;
  const effective = toLookupAddress(parsed);
  if (effective.family === 4) {
    return NEVER_BLOCK_RANGES.some((range) => rangeContains(range, effective));
  }
  if (GLOBAL_UNICAST_V6 === null || !rangeContains(GLOBAL_UNICAST_V6, effective)) return true;
  return DOCUMENTATION_V6 !== null && rangeContains(DOCUMENTATION_V6, effective);
}

const CRAWLER_LINE = /^([0-9A-Fa-f.:]{2,45}\/\d{1,3})\s+[\w-]{1,40};/u;

/** The verified-crawler file nginx includes (`<cidr> <operator>;`). Null when it lists nothing. */
export function parseCrawlerRanges(text: string): AddressRange[] | null {
  const ranges: AddressRange[] = [];
  for (const line of text.split('\n')) {
    const cidr = CRAWLER_LINE.exec(line.trim())?.[1];
    const range = cidr === undefined ? null : parseRange(cidr);
    if (range !== null) ranges.push(range);
  }
  return ranges.length > 0 ? ranges : null;
}

const OWN_ADDRESS_CACHE_MS = 10 * 60_000;

/**
 * This server's own addresses as far as the container can know them: its interfaces and whatever the
 * monitored domains resolve to. The host helper adds the host's interfaces and checks again.
 */
export function createOwnAddressReader(
  domains: readonly string[],
  resolve: (domain: string) => Promise<string[]> = async (domain) =>
    (await lookup(domain, { all: true })).map((entry) => entry.address),
  now: () => number = Date.now,
): () => Promise<Set<string>> {
  let cached: { atMs: number; addresses: Set<string> } | null = null;
  return async () => {
    if (cached !== null && now() - cached.atMs < OWN_ADDRESS_CACHE_MS) return cached.addresses;
    const local = Object.values(networkInterfaces())
      .flatMap((entries) => entries ?? [])
      .map((entry) => entry.address);
    const resolved = await Promise.all(domains.map((domain) => resolve(domain).catch(() => [])));
    const addresses = new Set(
      [...local, ...resolved.flat()]
        .filter((address) => parseAddress(address) !== null)
        .map(canonicalAddress),
    );
    cached = { atMs: now(), addresses };
    return addresses;
  };
}
