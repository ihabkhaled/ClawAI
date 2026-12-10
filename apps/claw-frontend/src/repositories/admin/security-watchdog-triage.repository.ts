import type { WatchdogResolution } from '../../enums/watchdog-resolution.enum';
import { apiClient } from '../../services/shared/api-client';
import type {
  WatchdogFalsePositive,
  WatchdogNewSuppression,
  WatchdogNote,
  WatchdogSuppression,
  WatchdogTriageData,
} from '../../types/watchdog-triage.types';

/** Triage on apps/claw-security-watchdog: notes, snooze, resolve, bulk acknowledge and suppressions. */
const BASE = '/admin/watchdog';

function alertPath(id: string): string {
  return `${BASE}/alerts/${encodeURIComponent(id)}`;
}

function listOf<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

export async function getWatchdogTriage(id: string): Promise<WatchdogTriageData> {
  const response = await apiClient.get<Partial<WatchdogTriageData>>(`${alertPath(id)}/triage`);
  return {
    notes: listOf<WatchdogNote>(response.data?.notes),
    snoozedUntil: response.data?.snoozedUntil ?? null,
    resolution: response.data?.resolution ?? null,
  };
}

export async function addWatchdogNote(id: string, text: string): Promise<void> {
  await apiClient.post(`${alertPath(id)}/notes`, { text });
}

export async function snoozeWatchdogAlert(id: string, minutes: number): Promise<void> {
  await apiClient.post(`${alertPath(id)}/snooze`, { minutes });
}

export async function resolveWatchdogAlert(
  id: string,
  resolution: WatchdogResolution,
  reason: string,
): Promise<void> {
  await apiClient.post(`${alertPath(id)}/resolve`, { resolution, reason });
}

export async function bulkAcknowledgeWatchdogAlerts(
  ids: readonly string[],
): Promise<{ acknowledged: number }> {
  const response = await apiClient.post<{ acknowledged: number }>(`${BASE}/alerts-bulk-ack`, {
    ids,
  });
  return response.data;
}

export async function listWatchdogSuppressions(): Promise<WatchdogSuppression[]> {
  const response = await apiClient.get<{ items?: unknown }>(`${BASE}/suppressions`);
  return listOf<WatchdogSuppression>(response.data?.items);
}

export async function createWatchdogSuppression(body: WatchdogNewSuppression): Promise<void> {
  await apiClient.post(`${BASE}/suppressions`, body);
}

export async function revokeWatchdogSuppression(id: string): Promise<void> {
  await apiClient.post(`${BASE}/suppressions/${encodeURIComponent(id)}/revoke`);
}

export async function listWatchdogFalsePositives(): Promise<WatchdogFalsePositive[]> {
  const response = await apiClient.get<{ items?: unknown }>(`${BASE}/false-positives`);
  return listOf<WatchdogFalsePositive>(response.data?.items);
}
