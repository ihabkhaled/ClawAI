import { canonicalAddress, parseAddress } from './ip-address';
import { CLOUD_PROVIDER_WORDS, KNOWN_SCANNER_NAMES } from './ip-intel.constants';
import type { AddressLocation } from './ip-intel.types';
import { researchScannerOf } from './research-scanners';

/** One address per line; comments and anything that is not an address are ignored. */
export function parseTorExitList(text: string): ReadonlySet<string> | null {
  const addresses = new Set<string>();
  for (const line of text.split('\n')) {
    const candidate = line.trim();
    if (parseAddress(candidate) !== null) addresses.add(canonicalAddress(candidate));
  }
  return addresses.size === 0 ? null : addresses;
}

export function addressTags(input: {
  address: string;
  location: AddressLocation | null;
  torExits: ReadonlySet<string> | null;
  banned: boolean;
}): string[] {
  const organisation = input.location?.organisation?.toLowerCase() ?? '';
  const words = new Set(organisation.split(/[^a-z0-9]+/));
  const tags: string[] = [];
  if (CLOUD_PROVIDER_WORDS.some((word) => words.has(word))) tags.push('cloud-provider');
  const named = KNOWN_SCANNER_NAMES.some((name) => organisation.includes(name));
  if (named || researchScannerOf(input.address) !== null) tags.push('known-scanner');
  if (input.torExits?.has(input.address) === true) tags.push('tor-exit');
  if (input.banned) tags.push('previously-banned');
  return tags;
}
