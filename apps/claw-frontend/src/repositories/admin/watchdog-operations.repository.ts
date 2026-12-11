import { apiClient } from '../../services/shared/api-client';
import type {
  WatchdogOnCall,
  WatchdogOpsStatus,
  WatchdogPosture,
} from '../../types/watchdog-operations.types';
import { normaliseWatchdogAlert } from '../../utilities/watchdog-alert-normalise.utility';

/** The read-only operations surface of the security watchdog (ADR-284). */
const BASE = '/admin/watchdog';

export async function getWatchdogOnCall(): Promise<WatchdogOnCall> {
  const response = await apiClient.get<WatchdogOnCall>(`${BASE}/on-call`);
  return { ...response.data, alerts: response.data.alerts.map(normaliseWatchdogAlert) };
}

export async function getWatchdogOpsStatus(): Promise<WatchdogOpsStatus> {
  const response = await apiClient.get<WatchdogOpsStatus>(`${BASE}/ops-status`);
  return response.data;
}

/** `month` as `2026-12`; null asks for the running month. */
export async function getWatchdogPosture(month: string | null): Promise<WatchdogPosture> {
  const query = month === null ? '' : `?month=${encodeURIComponent(month)}`;
  const response = await apiClient.get<WatchdogPosture>(`${BASE}/posture${query}`);
  return response.data;
}
