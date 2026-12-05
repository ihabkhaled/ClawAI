import { WatchdogDomain } from '@/enums/watchdog-domain.enum';

/** Alerts and actions advance server-side; poll like the webhook deliveries page does. */
export const WATCHDOG_POLL_MS = 10_000;

export const WATCHDOG_ALERTS_FETCH_LIMIT = 100;

export const WATCHDOG_ACTIONS_FETCH_LIMIT = 50;

/**
 * A heartbeat older than this reads STALE, not GREEN — a watcher that is merely a little behind.
 * Past DEAD_AFTER it reads DEAD: the watcher most likely died silently, which is the whole point of the
 * strip. Both are generous relative to every watcher's own poll interval (seconds to low minutes), so an
 * ordinary gap between polls never flips the colour.
 */
export const WATCHDOG_HEARTBEAT_STALE_AFTER_MS = 5 * 60_000;
export const WATCHDOG_HEARTBEAT_DEAD_AFTER_MS = 15 * 60_000;

/** Display order for the heartbeat strip and every domain-keyed table. */
export const WATCHDOG_DOMAIN_ORDER: readonly WatchdogDomain[] = [
  WatchdogDomain.LOG,
  WatchdogDomain.NETWORK,
  WatchdogDomain.NGINX,
  WatchdogDomain.CONTAINER,
  WatchdogDomain.MCP,
  WatchdogDomain.DB_POSTGRES,
  WatchdogDomain.DB_REDIS,
  WatchdogDomain.DB_MONGO,
  WatchdogDomain.CERT,
  WatchdogDomain.VULN,
];
