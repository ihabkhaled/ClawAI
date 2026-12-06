import { WatchdogDomain } from '@/enums/watchdog-domain.enum';

/** Alerts and actions advance server-side; poll like the webhook deliveries page does. */
export const WATCHDOG_POLL_MS = 10_000;

export const WATCHDOG_ALERTS_FETCH_LIMIT = 100;

export const WATCHDOG_ACTIONS_FETCH_LIMIT = 50;

/** Display order for the heartbeat strip and every domain-keyed table. */
export const WATCHDOG_DOMAIN_ORDER: readonly WatchdogDomain[] = [
  WatchdogDomain.LOG,
  WatchdogDomain.NETWORK,
  WatchdogDomain.NGINX,
  WatchdogDomain.CONTAINER,
  WatchdogDomain.MCP,
  WatchdogDomain.FAIL2BAN,
  WatchdogDomain.HOST,
  WatchdogDomain.DB_POSTGRES,
  WatchdogDomain.DB_REDIS,
  WatchdogDomain.DB_MONGO,
  WatchdogDomain.CERT,
  WatchdogDomain.VULN,
];
