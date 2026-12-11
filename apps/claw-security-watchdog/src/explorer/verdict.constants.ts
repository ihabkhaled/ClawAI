/**
 * What an event MEANS, next to how severe it is. Derived from `rawEvidence.kind` and the stored severity;
 * never stored on events. Order matters: the first list that holds one of an event's kinds wins.
 */
export const VERDICTS = ['incident', 'attack', 'posture', 'operational', 'activity'] as const;
export type Verdict = (typeof VERDICTS)[number];

/** Evidence of compromise or of a hostile action that succeeded. */
const INCIDENT_KINDS: readonly string[] = [
  'account-sign-in-after-failures',
  'secret-leaked',
  'egress-after-attack',
  'attack-served',
  'success-after-attack',
  'probe-succeeded',
  'credential-attack-succeeded',
  'auth-failure-burst-then-success',
  'internal-path-leak',
  'unknown-container',
  'privileged-container',
  'docker-socket-mount',
  'host-root-mount',
  'unexpected-image',
  'new-superuser',
  'new-role',
  'role-privilege-gained',
  'new-user',
  'new-acl-user',
  'acl-user-escalated',
  'auth-compromise-ssh-root',
  'auth-compromise-ssh-user',
  'auth-ssh-new-source',
  'host-ssh-login',
  'auth-sudoers-edit',
  'auth-sudo-unexpected-user',
  'auth-root-session-unexpected',
  'auth-cron-edit',
  'auth-new-user',
  'auth-new-group',
  'auth-user-modified',
  'auth-group-modified',
  'auth-user-deleted',
  'auth-password-changed',
  'auth-shell-changed',
  'log-tamper-multi-signal',
  'log-tamper-log-gap',
  'log-tamper-log-truncation',
  'log-tamper-out-of-order-timestamp',
  'log-chain-broken',
];

/** Hostile, with no sign that it succeeded. */
const ATTACK_KINDS: readonly string[] = [
  'decoy-hit',
  'session-changed',
  'account-sign-in-failures',
  'rate-limit-pressure',
  'fake-crawler-flood',
  'attack-signature',
  'path-sweep',
  'method-anomaly',
  'slow-scan',
  'large-response-after-attack',
  'path-traversal',
  'command-injection',
  'credential-shaped',
  'suspicious-tool-argument',
  'suspicious-mcp-server',
  'unexpected-connection-source',
  'connection-probing',
  'denied-call-burst',
  'auth-failure-burst',
  'login-failure-flood',
  'auth-sudo-failure-burst',
  'auth-sudo-ambiguous-line',
  'unauthenticated-access-burst',
  'error-rate-from-one-source',
  'traffic-spike-with-high-error-rate',
  'unexpected-admin-access',
  'unexpected-admin-db-access',
  'risky-command-from-unexpected-client',
  'unusually-large-bulk-write',
  'unusually-large-bulk-read',
  'injection-shaped-query',
  'repeated-auth-failure',
  'sensitive-table-access',
  'watchdog-admin-forged-token',
  'fail2ban-ban',
  'fail2ban-ban-burst',
  'fail2ban-ban-spike',
  'cve-probed',
];

/** A weakness in how something is configured. */
const POSTURE_KINDS: readonly string[] = [
  'sensitive-mount',
  'host-network',
  'root-process',
  'auth-sudo-root-shell',
  'auth-su-root',
  'new-vulnerability',
  'unexpected-open-port',
  'unexpected-outbound',
  'internet-exposed',
  'auth-disabled',
  'no-authentication',
  'hba-trust',
  'hba-weak-method',
  'weak-password-hashing',
  'new-extension',
  'config-drift',
  'config-drift-confirmed',
  'tls-cert-expired',
  'tls-cert-expiring-soon',
  'tls-cert-unparseable',
  'exposure-port-open',
  'exposure-file',
  'exposure-header',
  'exposure-tls',
];

/** The platform or the monitoring itself is unwell; nobody hostile is implied. */
const OPERATIONAL_KINDS: readonly string[] = [
  'crash-loop',
  'oom-killed',
  'container-oom',
  'unhealthy',
  'not-running',
  'container-missing',
  'host-failed-units',
  'host-disk-high',
  'host-memory-high',
  'host-load-high',
  'disk-usage',
  'disk-full',
  'connection-spike',
  'long-running-query',
  'memory-spike',
  'key-count-spike',
  'error-rate-spike',
  'traffic-spike',
  'tool-call-spike',
  'tls-cert-missing',
  'tls-cert-unreadable',
  'config-source-unavailable',
  'monitoring-gap',
  'log-input-lost',
  'watchers-silenced',
  'exposure-unreachable',
];

const ACTIVITY_KINDS: readonly string[] = [
  'self-probe',
  'fail2ban-unban',
  'fail2ban-unban-burst',
  'mcp-server-registered',
  'host-reboot-required',
  'host-security-updates',
  'exposure-fixed',
  'deployment',
];

export const VERDICT_KINDS: readonly { verdict: Verdict; kinds: readonly string[] }[] = [
  { verdict: 'incident', kinds: INCIDENT_KINDS },
  { verdict: 'attack', kinds: ATTACK_KINDS },
  { verdict: 'posture', kinds: POSTURE_KINDS },
  { verdict: 'operational', kinds: OPERATIONAL_KINDS },
  { verdict: 'activity', kinds: ACTIVITY_KINDS },
];

/**
 * For events that carry NO kind (older rows of the db, cert, vuln and chain events). Every pattern is anchored at the
 * start of the summary, so a user name or a path quoted later in the text cannot change the verdict.
 * The same strings run in JavaScript and in `$regexMatch`.
 */
export const SUMMARY_VERDICTS: readonly { verdict: Verdict; patterns: readonly string[] }[] = [
  {
    verdict: 'incident',
    patterns: [
      "^Watchdog's own tamper-evident log chain is broken",
      '^A new Mongo user ',
      '^A new Redis ACL user ',
      '^Redis ACL user ',
    ],
  },
  {
    verdict: 'attack',
    patterns: [
      '^Repeated authentication failures for ',
      '^Injection-shaped query pattern ',
      '^Query touched sensitive-looking ',
      '^[0-9]+ Mongo auth failures from ',
      '^[0-9]+ unauthenticated Redis access attempts ',
      '^Unexpected client [^ ]+ accessed Mongo admin database ',
      '^Risky Redis command ',
      '^Unusually large bulk ',
    ],
  },
  {
    verdict: 'posture',
    patterns: [
      '^Mongo is reachable from outside ',
      '^Redis is reachable from outside ',
      '^Mongo [^ ]+ runs without access control',
      '^Redis user "',
      '^TLS certificate for ',
    ],
  },
  {
    verdict: 'operational',
    patterns: [
      '^Connection count spike ',
      '^Watcher\\(s\\) stopped emitting heartbeats, possible silencing',
      '^Could not read the TLS certificate ',
      '^Redis used_memory jumped ',
      '^Redis key count jumped ',
    ],
  },
];

/** Vulnerability advisories carry no kind; they are posture whatever their severity. */
export const VULNERABILITY_DOMAIN = 'vuln';
