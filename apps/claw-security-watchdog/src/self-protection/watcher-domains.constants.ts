/**
 * The ten dashboard domains (`WatchdogDomain` in `shared/event-bus.ts`, mirrored by the admin
 * dashboard) and which watcher feeds which. Several domains can share one watcher (the
 * Redis+Mongo watcher feeds `db-redis` and `db-mongo`; cert-vuln feeds `cert` and `vuln`), so a
 * watcher's one heartbeat and status fan out to every domain it owns. This is the single place
 * that mapping lives.
 */

export const WATCHER_DOMAINS: Readonly<Record<string, readonly string[]>> = {
  container: ['container'],
  'db-postgres': ['db-postgres'],
  'db-redis-mongo': ['db-redis', 'db-mongo'],
  log: ['log'],
  network: ['network'],
  nginx: ['nginx'],
  'cert-vuln': ['cert', 'vuln'],
  mcp: ['mcp'],
  fail2ban: ['fail2ban'],
  host: ['host'],
};

/** Every dashboard domain, in the order the dashboard lists them. */
export const DASHBOARD_DOMAINS: readonly string[] = [
  'container',
  'db-postgres',
  'db-redis',
  'db-mongo',
  'log',
  'network',
  'nginx',
  'cert',
  'vuln',
  'mcp',
  'fail2ban',
  'host',
];

/** A watcher this module does not know maps to a domain named after itself. */
export function domainsForWatcher(watcherName: string): readonly string[] {
  // eslint-disable-next-line security/detect-object-injection -- watcher names are internal literals.
  return WATCHER_DOMAINS[watcherName] ?? [watcherName];
}
