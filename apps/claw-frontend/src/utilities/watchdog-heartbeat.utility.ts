import { WATCHDOG_DOMAIN_ORDER } from '@/constants/admin-watchdog.constants';
import { WatchdogHeartbeatStatus } from '@/enums/watchdog-heartbeat-status.enum';
import type { WatchdogHeartbeat, WatchdogHeartbeatRow } from '@/types/security-watchdog.types';

const STATUS_BY_STATE: Readonly<Record<string, WatchdogHeartbeatStatus>> = {
  ACTIVE: WatchdogHeartbeatStatus.ACTIVE,
  IDLE: WatchdogHeartbeatStatus.IDLE,
  SILENCED: WatchdogHeartbeatStatus.SILENCED,
};

/**
 * The service decides a watcher's state (active / idle / silenced) from its heartbeat, not from the last
 * event, so a quiet healthy watcher is never painted dead here. A missing or unrecognised state is UNKNOWN,
 * never green.
 */
export function resolveWatchdogHeartbeatStatus(
  state: string | null | undefined,
): WatchdogHeartbeatStatus {
  return STATUS_BY_STATE[(state ?? '').toUpperCase()] ?? WatchdogHeartbeatStatus.UNKNOWN;
}

/**
 * Merges the server's heartbeats onto the fixed domain list, so a domain the server never mentions still
 * shows a row (UNKNOWN) instead of silently vanishing from the strip — that silence is exactly the failure
 * this strip exists to surface.
 */
export function buildWatchdogHeartbeatRows(
  heartbeats: readonly WatchdogHeartbeat[],
): WatchdogHeartbeatRow[] {
  const byDomain = new Map(heartbeats.map((heartbeat) => [heartbeat.domain, heartbeat]));
  return WATCHDOG_DOMAIN_ORDER.map((domain) => {
    const heartbeat = byDomain.get(domain);
    return {
      domain,
      status: resolveWatchdogHeartbeatStatus(heartbeat?.state),
      reason: heartbeat?.reason ?? null,
      message: heartbeat?.message ?? '',
      lastHeartbeatAt: heartbeat?.lastHeartbeatAt ?? null,
      severity: heartbeat?.severity ?? null,
      intervalSeconds: heartbeat?.intervalSeconds ?? null,
    };
  });
}

/** Rows that are not actively monitoring: idle, silenced, or unknown. */
export function getWatchdogNotMonitoringRows(
  rows: readonly WatchdogHeartbeatRow[],
): WatchdogHeartbeatRow[] {
  return rows.filter((row) => row.status !== WatchdogHeartbeatStatus.ACTIVE);
}
