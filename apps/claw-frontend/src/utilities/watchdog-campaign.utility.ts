import { WATCHDOG_CAMPAIGN_LIST_MAX } from '@/constants/watchdog-campaign.constants';
import type { WatchdogAlert } from '@/types/security-watchdog.types';
import type {
  WatchdogCampaign,
  WatchdogCampaignSpan,
  WatchdogProbeFamily,
} from '@/types/watchdog-campaign.types';

function toRecord(raw: unknown): Record<string, unknown> | null {
  return raw !== null && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : null;
}

function toText(raw: unknown): string {
  return typeof raw === 'string' ? raw : '';
}

function toTexts(raw: unknown): string[] {
  return Array.isArray(raw)
    ? raw
        .filter((entry): entry is string => typeof entry === 'string' && entry !== '')
        .slice(0, WATCHDOG_CAMPAIGN_LIST_MAX)
    : [];
}

/** The campaign of an alert, or undefined when it has none or the answer is unreadable. */
export function toWatchdogCampaign(raw: unknown): WatchdogCampaign | undefined {
  const record = toRecord(raw);
  const requests = record?.['requests'];
  if (record === null || typeof requests !== 'number') {
    return undefined;
  }
  const sources = toTexts(record['sources']);
  const sourceCount = record['sourceCount'];
  return {
    family: toText(record['family']),
    requests,
    paths: toTexts(record['paths']),
    sources,
    sourceCount: typeof sourceCount === 'number' ? sourceCount : sources.length,
    startedAt: toText(record['startedAt']),
    lastAt: toText(record['lastAt']),
    noise: record['noise'] === true,
  };
}

/** `evidence.probeFamily`, or undefined when the evidence names no family. */
export function toWatchdogProbeFamily(evidence: unknown): WatchdogProbeFamily | undefined {
  const record = toRecord(toRecord(evidence)?.['probeFamily']);
  if (record === null || toText(record['name']) === '') {
    return undefined;
  }
  return {
    id: toText(record['id']),
    name: toText(record['name']),
    cves: toTexts(record['cves']),
  };
}

/**
 * The row's alert, with the probe family of its loaded detail when the list answer carried none, so the
 * summary is shown once and complete.
 */
export function withWatchdogProbeFamily(
  alert: WatchdogAlert,
  loaded: WatchdogAlert | undefined,
): WatchdogAlert {
  if (alert.probeFamily !== undefined || loaded?.id !== alert.id) {
    return alert;
  }
  return { ...alert, probeFamily: loaded.probeFamily };
}

/** How long the run lasted, in the largest unit that fits; null when unreadable or under a second. */
export function getWatchdogCampaignSpan(
  startedAt: string,
  lastAt: string,
): WatchdogCampaignSpan | null {
  const seconds = Math.round((Date.parse(lastAt) - Date.parse(startedAt)) / 1000);
  if (!Number.isFinite(seconds) || seconds < 1) {
    return null;
  }
  if (seconds < 60) {
    return { key: 'adminWatchdog.address.campaign.spanSeconds', count: seconds };
  }
  if (seconds < 3600) {
    return { key: 'adminWatchdog.address.campaign.spanMinutes', count: Math.round(seconds / 60) };
  }
  return { key: 'adminWatchdog.address.campaign.spanHours', count: Math.round(seconds / 3600) };
}
