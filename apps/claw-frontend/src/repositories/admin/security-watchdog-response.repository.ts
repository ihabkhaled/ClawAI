import { apiClient } from '../../services/shared/api-client';
import type {
  WatchdogAiOverview,
  WatchdogAiSettings,
  WatchdogAlertAiData,
  WatchdogAutoBlockOverview,
  WatchdogBlockLists,
} from '../../types/watchdog-response.types';

/** Auto-block and AI analysis on apps/claw-security-watchdog (ADR-282). */
const BASE = '/admin/watchdog';

export async function getWatchdogAutoBlock(): Promise<WatchdogAutoBlockOverview> {
  const response = await apiClient.get<WatchdogAutoBlockOverview>(`${BASE}/response`);
  return response.data;
}

export async function listWatchdogBlocks(): Promise<WatchdogBlockLists> {
  const response = await apiClient.get<Partial<WatchdogBlockLists>>(`${BASE}/response/blocks`);
  return { active: response.data?.active ?? [], history: response.data?.history ?? [] };
}

export async function setWatchdogAutoBlock(enabled: boolean): Promise<void> {
  await apiClient.post(`${BASE}/response/settings`, { enabled });
}

export async function unblockWatchdogAddress(blockId: string): Promise<void> {
  await apiClient.post(`${BASE}/response/blocks/${encodeURIComponent(blockId)}/unblock`);
}

export async function getWatchdogAi(): Promise<WatchdogAiOverview> {
  const response = await apiClient.get<WatchdogAiOverview>(`${BASE}/ai`);
  return response.data;
}

export async function saveWatchdogAiSettings(settings: WatchdogAiSettings): Promise<void> {
  await apiClient.post(`${BASE}/ai/settings`, settings);
}

export async function getWatchdogAlertAnalysis(alertId: string): Promise<WatchdogAlertAiData> {
  const response = await apiClient.get<WatchdogAlertAiData>(
    `${BASE}/ai/analyses/${encodeURIComponent(alertId)}`,
  );
  return response.data;
}

export async function analyseWatchdogAlert(alertId: string): Promise<WatchdogAlertAiData> {
  const response = await apiClient.post<WatchdogAlertAiData>(
    `${BASE}/ai/analyses/${encodeURIComponent(alertId)}`,
  );
  return response.data;
}
