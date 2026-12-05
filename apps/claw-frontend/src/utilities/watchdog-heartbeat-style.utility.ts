import { WatchdogHeartbeatStatus } from '@/enums/watchdog-heartbeat-status.enum';

/**
 * Colour AND shape, never colour alone (the status word beside it carries the meaning for anyone who
 * cannot tell the dots apart). GREEN pulses softly so a glance distinguishes "alive" from a flat dot.
 */
const WATCHDOG_HEARTBEAT_DOT_CLASSES: Record<WatchdogHeartbeatStatus, string> = {
  [WatchdogHeartbeatStatus.GREEN]: 'bg-success',
  [WatchdogHeartbeatStatus.STALE]: 'bg-warning',
  [WatchdogHeartbeatStatus.DEAD]: 'bg-destructive',
  [WatchdogHeartbeatStatus.UNKNOWN]: 'bg-muted-foreground/40',
};

const WATCHDOG_HEARTBEAT_TEXT_CLASSES: Record<WatchdogHeartbeatStatus, string> = {
  [WatchdogHeartbeatStatus.GREEN]: 'text-success',
  [WatchdogHeartbeatStatus.STALE]: 'text-warning',
  [WatchdogHeartbeatStatus.DEAD]: 'text-destructive',
  [WatchdogHeartbeatStatus.UNKNOWN]: 'text-muted-foreground',
};

export function getWatchdogHeartbeatDotClass(status: WatchdogHeartbeatStatus): string {
  return WATCHDOG_HEARTBEAT_DOT_CLASSES[status];
}

export function getWatchdogHeartbeatTextClass(status: WatchdogHeartbeatStatus): string {
  return WATCHDOG_HEARTBEAT_TEXT_CLASSES[status];
}
