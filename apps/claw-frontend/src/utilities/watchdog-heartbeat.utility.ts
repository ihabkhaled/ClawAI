import {
  WATCHDOG_DOMAIN_ORDER,
  WATCHDOG_HEARTBEAT_DEAD_AFTER_MS,
  WATCHDOG_HEARTBEAT_STALE_AFTER_MS,
} from '@/constants/admin-watchdog.constants';
import { WatchdogHeartbeatStatus } from '@/enums/watchdog-heartbeat-status.enum';
import type { WatchdogHeartbeat, WatchdogHeartbeatRow } from '@/types/security-watchdog.types';

/** Never seen -> UNKNOWN; otherwise GREEN/STALE/DEAD by age against the two thresholds. */
export function resolveWatchdogHeartbeatStatus(
  lastSeenAt: string | null,
  now: number,
): WatchdogHeartbeatStatus {
  if (lastSeenAt === null) {
    return WatchdogHeartbeatStatus.UNKNOWN;
  }
  const seenAtMs = new Date(lastSeenAt).getTime();
  if (Number.isNaN(seenAtMs)) {
    return WatchdogHeartbeatStatus.UNKNOWN;
  }
  const ageMs = now - seenAtMs;
  if (ageMs < 0 || ageMs <= WATCHDOG_HEARTBEAT_STALE_AFTER_MS) {
    return WatchdogHeartbeatStatus.GREEN;
  }
  if (ageMs <= WATCHDOG_HEARTBEAT_DEAD_AFTER_MS) {
    return WatchdogHeartbeatStatus.STALE;
  }
  return WatchdogHeartbeatStatus.DEAD;
}

/**
 * Merges the server's heartbeats onto the fixed domain list, so a domain the server never mentions still
 * shows a row (UNKNOWN) instead of silently vanishing from the strip — that silence is exactly the failure
 * this strip exists to surface.
 */
export function buildWatchdogHeartbeatRows(
  heartbeats: readonly WatchdogHeartbeat[],
  now: number,
): WatchdogHeartbeatRow[] {
  const byDomain = new Map(heartbeats.map((heartbeat) => [heartbeat.domain, heartbeat]));
  return WATCHDOG_DOMAIN_ORDER.map((domain) => {
    const lastSeenAt = byDomain.get(domain)?.lastSeenAt ?? null;
    return {
      domain,
      lastSeenAt,
      status: resolveWatchdogHeartbeatStatus(lastSeenAt, now),
    };
  });
}
