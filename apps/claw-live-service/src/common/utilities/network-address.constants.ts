/** IPv4 ranges that are never a public stream origin: [network, prefix]. */
export const BLOCKED_IPV4_SUBNETS: ReadonlyArray<readonly [string, number]> = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
];

/**
 * The only IPv6 space a public host can sit in. An IPv6 address outside it is refused without being
 * listed: unspecified, loopback, IPv4-compatible (::/96), IPv4-mapped, NAT64 (64:ff9b::/96 and
 * 64:ff9b:1::/48), discard and dummy (100::/63), SRv6 SIDs (5f00::/16), unique local, link local,
 * site local (fec0::/10), multicast and everything IANA has not assigned.
 */
export const GLOBAL_UNICAST_IPV6_SUBNET: readonly [string, number] = ['2000::', 3];

/**
 * Ranges INSIDE global unicast that are not a public host (IANA IPv6 special-purpose registry,
 * read 2026-11-29): IETF protocol assignments (Teredo and benchmarking among them), documentation
 * (both blocks) and 6to4, which carries any IPv4 address, a private one included.
 */
export const BLOCKED_IPV6_SUBNETS: ReadonlyArray<readonly [string, number]> = [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
];

/** HTTP statuses that name another location to fetch. */
export const REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);
