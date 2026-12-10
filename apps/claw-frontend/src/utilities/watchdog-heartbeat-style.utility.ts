import { WatchdogHeartbeatStatus } from '@/enums/watchdog-heartbeat-status.enum';

/**
 * Colour AND shape, never colour alone (the status word beside it carries the meaning for anyone who
 * cannot tell the dots apart). IDLE is amber (alive but nothing to watch), SILENCED red.
 */
const WATCHDOG_HEARTBEAT_DOT_CLASSES: Record<WatchdogHeartbeatStatus, string> = {
  [WatchdogHeartbeatStatus.ACTIVE]: 'bg-success',
  [WatchdogHeartbeatStatus.IDLE]: 'bg-warning',
  [WatchdogHeartbeatStatus.SILENCED]: 'bg-destructive',
  [WatchdogHeartbeatStatus.UNKNOWN]: 'bg-muted-foreground/40',
};

const WATCHDOG_HEARTBEAT_TEXT_CLASSES: Record<WatchdogHeartbeatStatus, string> = {
  [WatchdogHeartbeatStatus.ACTIVE]: 'text-emerald-800 dark:text-success',
  [WatchdogHeartbeatStatus.IDLE]: 'text-amber-800 dark:text-warning',
  [WatchdogHeartbeatStatus.SILENCED]: 'text-destructive',
  [WatchdogHeartbeatStatus.UNKNOWN]: 'text-muted-foreground',
};

export function getWatchdogHeartbeatDotClass(status: WatchdogHeartbeatStatus): string {
  return WATCHDOG_HEARTBEAT_DOT_CLASSES[status];
}

export function getWatchdogHeartbeatTextClass(status: WatchdogHeartbeatStatus): string {
  return WATCHDOG_HEARTBEAT_TEXT_CLASSES[status];
}
