import { BlockList, isIP, isIPv4, isIPv6 } from 'node:net';

import {
  CLOUD_METADATA_HOSTNAMES,
  CLOUD_METADATA_IPV4_ADDRESSES,
  CLOUD_METADATA_IPV6_ADDRESSES,
  GLOBAL_UNICAST_IPV6_SUBNET,
  INTERNAL_HOSTNAME_SUFFIXES,
  IPV6_ADDRESS_GROUPS,
  LOOPBACK_HOSTNAMES,
  NON_PUBLIC_IPV4_SUBNETS,
  NON_PUBLIC_IPV6_SUBNETS,
} from './network-address.constants';

/**
 * Judging a destination address or host name for the server-side request forgery guards.
 *
 * IPv6 is judged on bytes or by `BlockList`, never on the textual form: `::ffff:7f00:1`,
 * `::ffff:127.0.0.1` and `0:0:0:0:0:ffff:7f00:1` are one address.
 *
 * These checks see the string they are given. A NAME that resolves inside the network passes
 * `isPublicUrlHost`: a caller that can resolve must check every answer with `isPublicIpAddress`,
 * and connect to the address it checked.
 */

let nonPublicList: BlockList | undefined;
let globalIpv6List: BlockList | undefined;

function nonPublic(): BlockList {
  if (nonPublicList !== undefined) {
    return nonPublicList;
  }
  const list = new BlockList();
  for (const [network, prefix] of NON_PUBLIC_IPV4_SUBNETS) {
    list.addSubnet(network, prefix, 'ipv4');
  }
  for (const [network, prefix] of NON_PUBLIC_IPV6_SUBNETS) {
    list.addSubnet(network, prefix, 'ipv6');
  }
  nonPublicList = list;
  return list;
}

function globalIpv6(): BlockList {
  if (globalIpv6List !== undefined) {
    return globalIpv6List;
  }
  const list = new BlockList();
  list.addSubnet(GLOBAL_UNICAST_IPV6_SUBNET[0], GLOBAL_UNICAST_IPV6_SUBNET[1], 'ipv6');
  globalIpv6List = list;
  return list;
}

/** Strips the brackets `URL.hostname` keeps around an IPv6 literal. */
export function unbracketHost(hostname: string): string {
  return hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname;
}

function ipv4Bytes(address: string): number[] {
  return address.split('.').map((part) => Number.parseInt(part, 10));
}

function splitGroups(text: string): string[] {
  return text === '' ? [] : text.split(':');
}

/** Rewrites a dotted IPv4 tail (`::ffff:1.2.3.4`) as two hex groups. */
function hexTail(address: string): string {
  const tail = address.slice(address.lastIndexOf(':') + 1);
  if (!isIPv4(tail)) {
    return address;
  }
  const [a = 0, b = 0, c = 0, d = 0] = ipv4Bytes(tail);
  const high = ((a << 8) | b).toString(16);
  const low = ((c << 8) | d).toString(16);
  return `${address.slice(0, address.length - tail.length)}${high}:${low}`;
}

/** The 16 bytes of an IPv6 address in any textual spelling, or null. */
function ipv6Bytes(address: string): number[] | null {
  if (!isIPv6(address)) {
    return null;
  }
  const halves = hexTail(address.toLowerCase()).split('::');
  const head = splitGroups(halves[0] ?? '');
  const rest = splitGroups(halves[1] ?? '');
  const fill = Math.max(0, IPV6_ADDRESS_GROUPS - head.length - rest.length);
  const groups = halves.length > 1 ? [...head, ...Array<string>(fill).fill('0'), ...rest] : head;
  if (groups.length !== IPV6_ADDRESS_GROUPS) {
    return null;
  }
  return groups.flatMap((group) => {
    const value = Number.parseInt(group, 16);
    return [(value >> 8) & 0xff, value & 0xff];
  });
}

function allZero(bytes: readonly number[], from: number, to: number): boolean {
  return bytes.slice(from, to).every((value) => value === 0);
}

/** `::ffff:0:0/96`: a socket opened to it is a plain IPv4 connection. */
function isMapped(bytes: readonly number[]): boolean {
  return allZero(bytes, 0, 10) && bytes[10] === 0xff && bytes[11] === 0xff;
}

/** `64:ff9b::/96`, the well-known NAT64 prefix: a translator forwards it to the IPv4 tail. */
function isWellKnownNat64(bytes: readonly number[]): boolean {
  return (
    bytes[0] === 0 &&
    bytes[1] === 0x64 &&
    bytes[2] === 0xff &&
    bytes[3] === 0x9b &&
    allZero(bytes, 4, 12)
  );
}

/** Every IPv4 address an IPv6 address can carry: mapped, NAT64, compatible and 6to4. */
function carriedIpv4(bytes: readonly number[]): string | null {
  if (isMapped(bytes) || isWellKnownNat64(bytes) || allZero(bytes, 0, 12)) {
    return bytes.slice(12).join('.');
  }
  return bytes[0] === 0x20 && bytes[1] === 0x02 ? bytes.slice(2, 6).join('.') : null;
}

/**
 * True only for a routable public address. A string that is not an IP address (a name, a decimal
 * or hex IPv4 spelling) is NOT public: the function fails closed.
 */
export function isPublicIpAddress(address: string): boolean {
  const ip = unbracketHost(address).split('%')[0] ?? '';
  if (isIPv4(ip)) {
    return !nonPublic().check(ip, 'ipv4');
  }
  const bytes = ipv6Bytes(ip);
  if (bytes === null) {
    return false;
  }
  if (isMapped(bytes) || isWellKnownNat64(bytes)) {
    return !nonPublic().check(bytes.slice(12).join('.'), 'ipv4');
  }
  return globalIpv6().check(ip, 'ipv6') && !nonPublic().check(ip, 'ipv6');
}

function isMetadataAddress(ip: string): boolean {
  if (isIPv4(ip)) {
    return CLOUD_METADATA_IPV4_ADDRESSES.includes(ip);
  }
  const bytes = ipv6Bytes(ip);
  if (bytes === null) {
    return false;
  }
  const carried = carriedIpv4(bytes);
  if (carried !== null && CLOUD_METADATA_IPV4_ADDRESSES.includes(carried)) {
    return true;
  }
  const canonical = bytes.join('.');
  return CLOUD_METADATA_IPV6_ADDRESSES.some((entry) => ipv6Bytes(entry)?.join('.') === canonical);
}

/** A host name the way DNS reads it: lower case, without brackets or trailing root dots. */
function normalizeHost(hostname: string): string {
  const bare = unbracketHost(hostname.toLowerCase());
  let end = bare.length;
  while (end > 0 && bare[end - 1] === '.') {
    end -= 1;
  }
  return bare.slice(0, end);
}

/**
 * True when a host (name or address, bracketed or not) is a cloud metadata endpoint, in any
 * spelling, an IPv6 address that carries the IPv4 endpoint included.
 */
export function isCloudMetadataHost(hostname: string): boolean {
  const host = normalizeHost(hostname);
  if (CLOUD_METADATA_HOSTNAMES.has(host)) {
    return true;
  }
  const ip = host.split('%')[0] ?? '';
  return isIP(ip) !== 0 && isMetadataAddress(ip);
}

/**
 * True when a host NAME (not an IP literal) can only mean something inside a network: loopback,
 * an internal suffix, or a single label such as a compose service name.
 */
export function isInternalHostname(hostname: string): boolean {
  const host = normalizeHost(hostname);
  return (
    LOOPBACK_HOSTNAMES.has(host) ||
    !host.includes('.') ||
    INTERNAL_HOSTNAME_SUFFIXES.some((suffix) => host.endsWith(suffix))
  );
}

/**
 * True when `URL.hostname` is safe to treat as a public destination on its text alone. Pass the
 * hostname a WHATWG URL parsed: it has already folded decimal, hex and octal IPv4 spellings.
 */
export function isPublicUrlHost(hostname: string): boolean {
  const host = normalizeHost(hostname);
  if (host === '' || isCloudMetadataHost(host)) {
    return false;
  }
  return isIP(host.split('%')[0] ?? '') === 0 ? !isInternalHostname(host) : isPublicIpAddress(host);
}
