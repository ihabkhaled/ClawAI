import type { WatchdogAlert } from '@/types/security-watchdog.types';
import type {
  WatchdogAlertContext,
  WatchdogAlertDetailData,
  WatchdogAlertEvidence,
  WatchdogAlertGuidance,
  WatchdogAlertQuery,
  WatchdogAlertTimelineEntry,
  WatchdogBan,
  WatchdogEvidenceMatch,
} from '@/types/watchdog-attack.types';
import { toWatchdogCampaign, toWatchdogProbeFamily } from '@/utilities/watchdog-campaign.utility';
import { toWatchdogEnumValue, withWatchdogDomain } from '@/utilities/watchdog-wire.utility';

function toRecord(raw: unknown): Record<string, unknown> | null {
  return raw !== null && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : null;
}

function toRecords(raw: unknown): Record<string, unknown>[] {
  return Array.isArray(raw)
    ? raw.map(toRecord).filter((entry): entry is Record<string, unknown> => entry !== null)
    : [];
}

function toText(raw: unknown): string | null {
  return typeof raw === 'string' && raw !== '' ? raw : null;
}

function toCount(raw: unknown): number | null {
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
}

/** The outcome word, lowercased; null when the service sent none. */
export function toWatchdogOutcomeWord(raw: unknown): string | null {
  return typeof raw === 'string' && raw.trim() !== '' ? raw.trim().toLowerCase() : null;
}

function toOutcomeCounts(raw: unknown): Record<string, number> {
  return Object.fromEntries(
    Object.entries(toRecord(raw) ?? {}).filter(
      (entry): entry is [string, number] => toCount(entry[1]) !== null,
    ),
  );
}

/** One alert as the service sends it, in the words of this page. */
export function normaliseWatchdogAlert(alert: WatchdogAlert): WatchdogAlert {
  return {
    ...withWatchdogDomain(alert),
    severity: toWatchdogEnumValue(alert.severity),
    status: alert.status === undefined ? undefined : alert.status.trim().toLowerCase(),
    source: toText(alert.source),
    outcome: toWatchdogOutcomeWord(alert.outcome),
    outcomeCounts: toOutcomeCounts(alert.outcomeCounts),
    campaign: toWatchdogCampaign(alert.campaign),
    probeFamily: toWatchdogProbeFamily((alert as { evidence?: unknown }).evidence),
  } as WatchdogAlert;
}

function toEvidence(raw: unknown): WatchdogAlertEvidence | null {
  const record = toRecord(raw);
  if (record === null) {
    return null;
  }
  const matches: WatchdogEvidenceMatch[] = toRecords(record['matches']).map((match) => ({
    category: toText(match['category']) ?? '',
    part: toText(match['part']) ?? '',
    pattern: toText(match['pattern']) ?? '',
  }));
  return {
    method: toText(record['method']),
    path: toText(record['path']),
    status: toCount(record['status']),
    bytesSent: toCount(record['bytesSent']),
    userAgent: toText(record['userAgent']),
    referer: toText(record['referer']),
    logFile: toText(record['logFile']),
    line: toText(record['line']),
    matches,
    requestId: toText(record['requestId']) ?? undefined,
    upstream: toText(record['upstream']) ?? undefined,
    host: toText(record['host']) ?? undefined,
    scanner: toText(record['scanner']) ?? undefined,
  };
}

function toGuidance(raw: unknown): WatchdogAlertGuidance | null {
  const record = toRecord(raw);
  if (record === null) {
    return null;
  }
  return {
    title: toText(record['title']) ?? '',
    meaning: toText(record['meaning']) ?? '',
    falsePositives: toText(record['falsePositives']) ?? '',
    check: toText(record['check']) ?? '',
    escalate: toText(record['escalate']) ?? '',
  };
}

function toContext(raw: unknown): WatchdogAlertContext | null {
  const record = toRecord(raw);
  if (record === null) {
    return null;
  }
  const bans: WatchdogBan[] = toRecords(record['bans']).map((ban) => ({
    at: toText(ban['at']) ?? '',
    jail: toText(ban['jail']) ?? '',
  }));
  return {
    windowHours: toCount(record['windowHours']),
    relatedAlerts: toCount(record['relatedAlerts']),
    relatedEvents: toCount(record['relatedEvents']),
    bans,
    signedInAt: toText(record['signedInAt']),
    adminAccessAt: toText(record['adminAccessAt']),
  };
}

function toQuery(raw: unknown): WatchdogAlertQuery | null {
  const record = toRecord(raw);
  const statement = toText(record?.['statement']);
  if (record === null || statement === null) {
    return null;
  }
  const patterns = record['matchedPatterns'];
  return {
    database: toText(record['database']),
    statement,
    matchedPatterns: Array.isArray(patterns)
      ? patterns.filter((pattern): pattern is string => typeof pattern === 'string')
      : [],
  };
}

function toTimeline(raw: unknown): WatchdogAlertTimelineEntry[] {
  return toRecords(raw).map((entry) => ({
    at: toText(entry['at']) ?? '',
    domain: toText(entry['domain']) ?? '',
    severity: toText(entry['severity']) ?? '',
    summary: toText(entry['summary']) ?? '',
    line: toText(entry['line']),
  }));
}

/** A detail answer with every missing part as null, so a thin or old alert never crashes the panel. */
export function normaliseWatchdogAlertDetail(raw: unknown): WatchdogAlertDetailData {
  const record = toRecord(raw);
  const alert = toRecord(record?.['alert']);
  if (record === null || alert === null) {
    throw new Error('watchdog-alert-detail-malformed');
  }
  return {
    alert: {
      ...normaliseWatchdogAlert(alert as unknown as WatchdogAlert),
      probeFamily: toWatchdogProbeFamily(record['evidence']),
    },
    evidence: toEvidence(record['evidence']),
    guidance: toGuidance(record['guidance']),
    context: toContext(record['context']),
    query: toQuery(record['query']),
    timeline: toTimeline(record['timeline']),
  };
}
