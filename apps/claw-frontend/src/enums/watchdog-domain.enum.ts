/** The twelve watcher domains the security-watchdog service runs (apps/claw-security-watchdog). Order here is
 * display order everywhere: the heartbeat strip, the alert and action tables, and the admin page's sections. */
export enum WatchdogDomain {
  LOG = 'LOG',
  NETWORK = 'NETWORK',
  NGINX = 'NGINX',
  CONTAINER = 'CONTAINER',
  MCP = 'MCP',
  FAIL2BAN = 'FAIL2BAN',
  HOST = 'HOST',
  DB_POSTGRES = 'DB_POSTGRES',
  DB_REDIS = 'DB_REDIS',
  DB_MONGO = 'DB_MONGO',
  CERT = 'CERT',
  VULN = 'VULN',
}
