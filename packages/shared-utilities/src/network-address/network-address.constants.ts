/**
 * The one table of addresses and names that are never a public destination, used by every
 * server-side request forgery guard that imports this package (rule 69).
 *
 * claw-live-service keeps its own copy of the same ranges
 * (`common/utilities/network-address.constants.ts`) and plugin-service its own egress table:
 * a range added here belongs in both.
 */

/** IPv4 ranges that are never a public destination: [network, prefix]. */
export const NON_PUBLIC_IPV4_SUBNETS: ReadonlyArray<readonly [string, number]> = [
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
 * The only IPv6 space a public host can sit in. Everything outside it is refused without being
 * listed: unspecified, loopback, IPv4-compatible (::/96), local-use NAT64 (64:ff9b:1::/48),
 * discard (100::/64), SRv6 SIDs (5f00::/16), unique local (fc00::/7), link local (fe80::/10),
 * site local (fec0::/10), multicast (ff00::/8) and all unassigned space. The two forms that only
 * wrap an IPv4 address (mapped and NAT64 64:ff9b::/96) are judged by that address instead.
 */
export const GLOBAL_UNICAST_IPV6_SUBNET: readonly [string, number] = ['2000::', 3];

/**
 * Ranges INSIDE global unicast that are not a public host (IANA IPv6 special-purpose registry):
 * IETF protocol assignments (Teredo and benchmarking among them), documentation (both blocks) and
 * 6to4, which carries any IPv4 address, a private one included.
 */
export const NON_PUBLIC_IPV6_SUBNETS: ReadonlyArray<readonly [string, number]> = [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
];

export const IPV6_ADDRESS_GROUPS = 8;

/**
 * Cloud instance-metadata and credential addresses: AWS / OpenStack / DigitalOcean / Azure,
 * Alibaba, Oracle, the AWS ECS and EKS credential endpoints, and AWS and Google over IPv6. They
 * hand credentials to anything that can send a GET, so no deployment setting ever allows them.
 */
export const CLOUD_METADATA_IPV4_ADDRESSES: readonly string[] = [
  '169.254.169.254',
  '100.100.100.200',
  '192.0.0.192',
  '169.254.170.2',
  '169.254.170.23',
];

export const CLOUD_METADATA_IPV6_ADDRESSES: readonly string[] = [
  'fd00:ec2::254',
  'fd00:ec2::23',
  'fd20:ce::254',
];

export const CLOUD_METADATA_HOSTNAMES: ReadonlySet<string> = new Set([
  'metadata.google.internal',
  'metadata.goog',
]);

/** Names that always mean "this machine". */
export const LOOPBACK_HOSTNAMES: ReadonlySet<string> = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
]);

/** Name suffixes that only ever name something inside a network. */
export const INTERNAL_HOSTNAME_SUFFIXES: readonly string[] = [
  '.localhost',
  '.local',
  '.localdomain',
  '.internal',
  '.intranet',
  '.lan',
  '.home.arpa',
];
