import { apiClient } from '../../services/shared/api-client';
import type {
  ListWatchdogActionsQuery,
  WatchdogAction,
  WatchdogAlert,
  WatchdogAlertAckResult,
  WatchdogHeartbeat,
} from '../../types/security-watchdog.types';

/**
 * apps/claw-security-watchdog's admin surface. Alerts and ack are the two routes the backend agent
 * confirmed; heartbeats and actions are shapes this frontend defines for that service to match (see the
 * JSDoc on each type in `types/security-watchdog.types.ts`) — the GET calls below fail with a plain 404
 * until the matching route ships, and the page's existing error-plus-retry state covers that case.
 */
const BASE = '/admin/watchdog';

export async function listWatchdogAlerts(limit: number): Promise<WatchdogAlert[]> {
  const response = await apiClient.get<WatchdogAlert[]>(`${BASE}/alerts?limit=${limit}`);
  return response.data;
}

export async function acknowledgeWatchdogAlert(id: string): Promise<WatchdogAlertAckResult> {
  const response = await apiClient.post<WatchdogAlertAckResult>(
    `${BASE}/alerts/${encodeURIComponent(id)}/ack`,
  );
  return response.data;
}

export async function listWatchdogHeartbeats(): Promise<WatchdogHeartbeat[]> {
  const response = await apiClient.get<WatchdogHeartbeat[]>(`${BASE}/heartbeats`);
  return response.data;
}

export async function listWatchdogActions(
  query: ListWatchdogActionsQuery,
): Promise<WatchdogAction[]> {
  const limit = query.limit ?? 50;
  const response = await apiClient.get<WatchdogAction[]>(`${BASE}/actions?limit=${limit}`);
  return response.data;
}
