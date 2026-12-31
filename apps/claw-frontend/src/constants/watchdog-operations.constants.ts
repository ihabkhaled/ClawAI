import { WatchdogCveVerdict } from '@/enums/watchdog-cve-verdict.enum';

/** Both scheduled jobs and watchdog domains appear in the watcher status list. */
export const WATCHDOG_WATCHER_NAME_LABEL_KEYS: Readonly<Record<string, string>> = {
  'exposure-check': 'adminWatchdog.operations.watchers.jobs.exposure-check',
  'deployment-markers': 'adminWatchdog.operations.watchers.jobs.deployment-markers',
  'exploit-watch': 'adminWatchdog.operations.watchers.jobs.exploit-watch',
  'metric-alerts': 'adminWatchdog.operations.watchers.jobs.metric-alerts',
  log: 'adminWatchdog.heartbeats.domains.LOG',
  network: 'adminWatchdog.heartbeats.domains.NETWORK',
  nginx: 'adminWatchdog.heartbeats.domains.NGINX',
  container: 'adminWatchdog.heartbeats.domains.CONTAINER',
  mcp: 'adminWatchdog.heartbeats.domains.MCP',
  fail2ban: 'adminWatchdog.heartbeats.domains.FAIL2BAN',
  host: 'adminWatchdog.heartbeats.domains.HOST',
  'db-postgres': 'adminWatchdog.heartbeats.domains.DB_POSTGRES',
  'db-redis': 'adminWatchdog.heartbeats.domains.DB_REDIS',
  'db-mongo': 'adminWatchdog.heartbeats.domains.DB_MONGO',
  cert: 'adminWatchdog.heartbeats.domains.CERT',
  vuln: 'adminWatchdog.heartbeats.domains.VULN',
};

export const WATCHDOG_POSTURE_RULE_LABEL_KEYS: Readonly<Record<string, string>> = {
  'attack-succeeded': 'adminWatchdog.operations.posture.rules.attack-succeeded',
  'urgent-alert-open': 'adminWatchdog.operations.posture.rules.urgent-alert-open',
  'old-alert-open': 'adminWatchdog.operations.posture.rules.old-alert-open',
  'watcher-silent': 'adminWatchdog.operations.posture.rules.watcher-silent',
  'watcher-blind': 'adminWatchdog.operations.posture.rules.watcher-blind',
  'exposure-critical': 'adminWatchdog.operations.posture.rules.exposure-critical',
  'exposure-weakness': 'adminWatchdog.operations.posture.rules.exposure-weakness',
  'exposure-not-checked': 'adminWatchdog.operations.posture.rules.exposure-not-checked',
  'probed-weakness-affected': 'adminWatchdog.operations.posture.rules.probed-weakness-affected',
};

export const WATCHDOG_CVE_VERDICT_LABEL_KEYS: Readonly<Record<string, string>> = {
  [WatchdogCveVerdict.AFFECTED]: 'adminWatchdog.operations.cves.verdict.affected',
  [WatchdogCveVerdict.NOT_AFFECTED]: 'adminWatchdog.operations.cves.verdict.not-affected',
  [WatchdogCveVerdict.NOT_RUNNING]: 'adminWatchdog.operations.cves.verdict.not-running',
  [WatchdogCveVerdict.UNKNOWN]: 'adminWatchdog.operations.cves.verdict.unknown',
};

/** The posture and exposure figures change slowly. */
export const WATCHDOG_OPERATIONS_POLL_MS = 60_000;
