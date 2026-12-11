import { apiClient } from '../../services/shared/api-client';
import type { WatchdogRowFlagging } from '../../types/watchdog-row-flagging.types';

/** The Postgres watcher's row-level flagging switch on apps/claw-security-watchdog. */
const BASE = '/admin/watchdog/row-flagging';

export async function getWatchdogRowFlagging(): Promise<WatchdogRowFlagging> {
  const response = await apiClient.get<WatchdogRowFlagging>(BASE);
  return response.data;
}

export async function setWatchdogRowFlagging(enabled: boolean): Promise<void> {
  await apiClient.post(`${BASE}/settings`, { enabled });
}
