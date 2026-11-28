/** auth-service route that records an abuse signal for an account (ADR-233). Service token, never via nginx. */
export const ABUSE_SIGNAL_PATH = '/api/v1/internal/abuse/signals';
/** The `source` auth-service stores with the signal; must match its `^[a-z0-9][a-z0-9._-]{0,39}$`. */
export const ABUSE_REPORT_SOURCE = 'workspace-service';
/** A report never holds a request open: it is sent after the answer path has moved on, and given up on quickly. */
export const ABUSE_REPORT_TIMEOUT_MS = 2000;
/** At most one report per user per code in this window, per process, so a scanner cannot flood auth-service. */
export const ABUSE_REPORT_THROTTLE_MS = 60_000;
/** Bound on remembered (code, user) pairs; past it expired ones are dropped and, if still full, new ones are not reported. */
export const ABUSE_REPORT_MAX_TRACKED = 10_000;

/** Name suffixes that only ever name something inside a network. */
export const INTERNAL_HOST_SUFFIXES: readonly string[] = [
  '.localhost',
  '.local',
  '.internal',
  '.localdomain',
];

/** IPv4 ranges that are never a public destination (loopback, private, link-local, carrier NAT). */
export const INTERNAL_IPV4_SUBNETS: ReadonlyArray<readonly [string, number]> = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
];

/** IPv6 ranges that are never a public destination (unspecified, loopback, ULA, link-local, IPv4-mapped). */
export const INTERNAL_IPV6_SUBNETS: ReadonlyArray<readonly [string, number]> = [
  ['::', 128],
  ['::1', 128],
  ['fc00::', 7],
  ['fe80::', 10],
  ['::ffff:0:0', 96],
];
