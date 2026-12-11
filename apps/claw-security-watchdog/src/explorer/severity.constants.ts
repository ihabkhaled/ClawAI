/** The four display classes of the explorer. Derived from an event's stored fields; never stored on events. */
export const SEVERITY_CLASSES = ['low', 'medium', 'high', 'critical'] as const;
export type SeverityClass = (typeof SEVERITY_CLASSES)[number];

/** Sort rank: a higher number is more severe. */
export const SEVERITY_RANK: Readonly<Record<SeverityClass, number>> = {
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

/** Events from this source are tamper signals (broken log chain, silenced watcher): always critical. */
export const TAMPER_SOURCE = 'watchdog-self-protection';

/** `rawEvidence.kind` values that carry an attack signature or an auth/ssh compromise. */
export const CRITICAL_THREAT_KINDS: readonly string[] = [
  'secret-leaked',
  'egress-after-attack',
  'account-sign-in-after-failures',
  'attack-signature',
  'path-traversal',
  'command-injection',
  'credential-shaped',
  'log-tamper-multi-signal',
  'auth-failure-burst-then-success',
  'unexpected-admin-access',
  'unexpected-admin-db-access',
  'risky-command-from-unexpected-client',
  'auth-compromise-ssh-root',
  'auth-compromise-ssh-user',
  'auth-sudoers-edit',
  'attack-served',
  'success-after-attack',
  'probe-succeeded',
  'credential-attack-succeeded',
  // The log watcher joins two signals on one request into one kind.
  'attack-signature+unexpected-admin-access',
];

/** Kinds that are high even when the stored severity is only `suspicious`. */
export const HIGH_KINDS: readonly string[] = [
  'tls-cert-expired',
  'tls-cert-missing',
  'container-oom',
  'oom-killed',
  'crash-loop',
];

/** Kinds that are a single weak line: a `suspicious` event of these stays low. */
export const LOW_SUSPICIOUS_KINDS: readonly string[] = [
  'nginx-access',
  'nginx-error',
  'connection-attempt',
  'out-of-order-timestamp',
  'monitoring-gap',
  'config-source-unavailable',
  // Guessing at paths that are not there: nothing came back.
  'path-sweep',
  'slow-scan',
];

/** A `suspicious` event of these kinds is low when the request got no content back (`rawEvidence.outcome`). */
export const OUTCOME_GRADED_KINDS: readonly string[] = ['attack-signature', 'method-anomaly'];

/** A monitoring gap on a watcher that WAS reporting (its input became unreadable): medium. */
export const MEDIUM_GAP_KINDS: readonly string[] = ['log-input-lost'];

/** Disk events carry `rawEvidence.usedPercent`. */
export const DISK_KINDS: readonly string[] = ['disk-usage', 'disk-full'];
export const DISK_HIGH_PERCENT = 95;
export const DISK_MEDIUM_PERCENT = 85;

/** fail2ban ban/unban events (domain network): low, except a ban in a recidive jail (medium). */
export const FAIL2BAN_KINDS: readonly string[] = ['fail2ban-ban', 'fail2ban-unban'];
export const FAIL2BAN_BAN_KIND = 'fail2ban-ban';
export const FAIL2BAN_RECIDIVE_FRAGMENT = 'recidive';
/** A ban of an IP that had at least this many failures (e.g. an ssh brute force) is medium. */
export const FAIL2BAN_MEDIUM_FAILURES = 10;

/** Host-health events (`host-*` kinds) carry their own class in `rawEvidence.level`. */
export const HOST_KIND_PREFIX = 'host-';
export const HOST_LEVELS: readonly string[] = ['low', 'medium', 'high'];

/** Heartbeat idle reasons that are quiet by design (never a gap). */
export const QUIET_IDLE_REASONS: readonly string[] = [
  'starting',
  'feed-not-wired',
  'source-not-configured',
];
