import { apiClient } from '../../services/shared/api-client';
import type {
  ListWatchdogActionsQuery,
  WatchdogAction,
  WatchdogAlert,
  WatchdogAlertAckResult,
  WatchdogHeartbeat,
} from '../../types/security-watchdog.types';
import { toWatchdogEnumValue, withWatchdogDomain } from '../../utilities/watchdog-wire.utility';

/**
 * apps/claw-security-watchdog's admin surface, reached through nginx at `/api/v1/admin/watchdog/*`
 * (ADR-274 amended): alerts, ack, heartbeats and actions. The service answers 401/403 itself for anyone
 * who is not an admin. Its words are lowercase ('db-postgres', 'high'); each call translates them to this
 * page's enums once, here.
 */
const BASE = '/admin/watchdog';

export async function listWatchdogAlerts(limit: number): Promise<WatchdogAlert[]> {
  const response = await apiClient.get<WatchdogAlert[]>(`${BASE}/alerts?limit=${limit}`);
  return response.data.map((alert) => ({
    ...withWatchdogDomain(alert),
    severity: toWatchdogEnumValue(alert.severity),
    status: alert.status === undefined ? undefined : alert.status.trim().toLowerCase(),
  })) as WatchdogAlert[];
}

export async function acknowledgeWatchdogAlert(id: string): Promise<WatchdogAlertAckResult> {
  const response = await apiClient.post<WatchdogAlertAckResult>(
    `${BASE}/alerts/${encodeURIComponent(id)}/ack`,
  );
  return response.data;
}

export async function listWatchdogHeartbeats(): Promise<WatchdogHeartbeat[]> {
  const response = await apiClient.get<Array<WatchdogHeartbeat & { state: string }>>(
    `${BASE}/heartbeats`,
  );
  return response.data.map((heartbeat) => ({
    ...withWatchdogDomain(heartbeat),
    state: toWatchdogEnumValue(heartbeat.state),
  })) as WatchdogHeartbeat[];
}

export async function listWatchdogActions(
  query: ListWatchdogActionsQuery,
): Promise<WatchdogAction[]> {
  const limit = query.limit ?? 50;
  const response = await apiClient.get<WatchdogAction[]>(`${BASE}/actions?limit=${limit}`);
  return response.data.map(withWatchdogDomain) as WatchdogAction[];
}
