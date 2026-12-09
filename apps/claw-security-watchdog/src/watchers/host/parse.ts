import { asArray, asBoolean, asNumber, asString, asStringArray, isRecord } from './json-guards';
import type { HostSnapshot } from './types';

function parseLoad(value: unknown): HostSnapshot['load'] {
  const numbers = asArray(value).filter(
    (entry): entry is number => typeof entry === 'number' && Number.isFinite(entry),
  );
  const [one, five, fifteen] = numbers;
  return numbers.length >= 3 && one !== undefined && five !== undefined && fifteen !== undefined
    ? [one, five, fifteen]
    : null;
}

/** Normalizes the parsed `host.json` object. Never throws on odd shapes. */
export function parseHostSnapshot(data: Record<string, unknown>): HostSnapshot {
  const memory = data['memory'];
  const memoryPercent =
    isRecord(memory) && typeof memory['usedPercent'] === 'number' ? memory['usedPercent'] : null;
  const uptime = data['uptimeSeconds'];

  return {
    disk: asArray(data['disk']).flatMap((entry) =>
      isRecord(entry) && typeof entry['usedPercent'] === 'number'
        ? [{ mount: asString(entry['mount'], '?'), usedPercent: entry['usedPercent'] }]
        : [],
    ),
    memoryUsedPercent: memoryPercent,
    load: parseLoad(data['load']),
    cpuCount: Math.max(1, Math.floor(asNumber(data['cpuCount'], 1))),
    failedUnits: asStringArray(data['failedUnits']),
    rebootRequired: asBoolean(data['rebootRequired']),
    securityUpdates: Math.max(0, Math.floor(asNumber(data['securityUpdates'], 0))),
    uptimeSeconds: typeof uptime === 'number' ? uptime : null,
    loggedInUsers: asArray(data['loggedInUsers']).flatMap((entry) =>
      isRecord(entry) && typeof entry['user'] === 'string'
        ? [{ user: entry['user'], from: asString(entry['from'], '') }]
        : [],
    ),
  };
}
