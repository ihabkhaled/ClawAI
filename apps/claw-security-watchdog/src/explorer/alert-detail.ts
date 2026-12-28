import { getDetectorGuidance } from '../catalog/detector-catalog';
import type { DetectorGuidance } from '../catalog/detector-catalog.types';
import { redactValue } from './export-redact';
import type { AlertSearchItem, ExplorerEventItem } from './explorer.types';

export const ALERT_CONTEXT_WINDOW_HOURS = 24;
export const ALERT_CONTEXT_COUNT_CAP = 1_000;
export const ALERT_CONTEXT_BAN_CAP = 5;
// invariant(security): bounds what one alert detail request reads and returns.
/** The newest events from the alert's source that the timeline shows. */
export const ALERT_TIMELINE_CAP = 50;

/** One event the watchdog saw from the alert's source, redacted on the way out. */
export interface AlertTimelineEntry {
  at: string;
  domain: string;
  severity: string;
  summary: string;
  /** The request line or caught query behind it; null when the event carried neither. */
  line: string | null;
}

export interface AlertEvidenceView {
  method: string | null;
  path: string | null;
  status: number | null;
  bytesSent: number | null;
  userAgent: string | null;
  referer: string | null;
  logFile: string | null;
  line: string | null;
  matches: { category: string; part: string; pattern: string }[];
  /** Access log v2 facts and the scanning tool the user agent names; absent when not recorded. */
  requestId?: string;
  upstream?: string;
  host?: string;
  scanner?: string;
  /** The known probe set the request belongs to, when it matched one. */
  probeFamily?: { id: string; name: string; cves: string[] };
}

/** The statement a database watcher caught, as stored: already redacted on the way out. */
export interface AlertQueryView {
  database: string | null;
  statement: string;
  matchedPatterns: string[];
}

export interface AlertContext {
  windowHours: number;
  /** Other alerts from the same source in the window (counted up to a cap). */
  relatedAlerts: number;
  relatedEvents: number;
  bans: { at: string; jail: string }[];
  /** The address had signed in, or reached an admin route, before this request. */
  signedInAt: string | null;
  adminAccessAt: string | null;
}

export interface AlertDetail {
  alert: AlertSearchItem;
  /** null when the alert's last event is gone (retention) or never carried request evidence. */
  evidence: AlertEvidenceView | null;
  /** The query a database alert caught; null for every other kind of alert. */
  query: AlertQueryView | null;
  guidance: DetectorGuidance | null;
  context: AlertContext;
  /** Events from the alert's source in the window, newest first, capped. */
  timeline: AlertTimelineEntry[];
}

export interface AlertDetailReaderPort {
  alertDetail(id: string, now: Date): Promise<AlertDetail | null>;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

const text = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value : null;

const amount = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;

function readMatches(value: unknown): AlertEvidenceView['matches'] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry: unknown) => {
    const { category, part, pattern } = asRecord(entry);
    return typeof category === 'string' && typeof part === 'string' && typeof pattern === 'string'
      ? [{ category, part, pattern }]
      : [];
  });
}

function readEdgeFacts(
  evidence: Record<string, unknown>,
): Pick<AlertEvidenceView, 'requestId' | 'upstream' | 'host' | 'scanner'> {
  const keys = ['requestId', 'upstream', 'host', 'scanner'] as const;
  return Object.fromEntries(
    keys.flatMap((key) => {
      // eslint-disable-next-line security/detect-object-injection -- `key` is from the list above.
      const value = text(evidence[key]);
      return value === null ? [] : [[key, value]];
    }),
  );
}

export function readProbeFamily(value: unknown): Pick<AlertEvidenceView, 'probeFamily'> {
  const { id, name, cves } = asRecord(value);
  if (typeof id !== 'string' || typeof name !== 'string') return {};
  const known: unknown[] = Array.isArray(cves) ? cves : [];
  return {
    probeFamily: { id, name, cves: known.filter((cve): cve is string => typeof cve === 'string') },
  };
}

/** The request facts of an event's `rawEvidence`, redacted again on the way out (old rows were not). */
export function toEvidenceView(rawEvidence: unknown): AlertEvidenceView | null {
  const raw = asRecord(redactValue(rawEvidence));
  const evidence = asRecord(raw['evidence']);
  const view: AlertEvidenceView = {
    method: text(evidence['method']),
    path: text(evidence['path']),
    status: amount(evidence['status']),
    bytesSent: amount(evidence['bytesSent']),
    userAgent: text(evidence['userAgent']),
    referer: text(evidence['referer']),
    logFile: text(raw['filePath']),
    line: text(evidence['line']),
    matches: readMatches(evidence['matches']),
    ...readEdgeFacts(evidence),
    ...readProbeFamily(evidence['probeFamily']),
  };
  const empty = view.method === null && view.path === null && view.line === null;
  return empty ? null : view;
}

function readMatchedPatterns(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === 'string');
}

/** A database alert stores its catching query at the top of `rawEvidence`, redacted like everything else. */
export function toQueryView(rawEvidence: unknown): AlertQueryView | null {
  const raw = asRecord(redactValue(rawEvidence));
  const statement = text(raw['normalizedQuery']);
  return statement === null
    ? null
    : {
        database: text(raw['database']),
        statement,
        matchedPatterns: readMatchedPatterns(raw['matchedPatterns']),
      };
}

/** One event of the source's timeline as the admin sees it: redacted again on the way out. */
export function toTimelineEntry(event: ExplorerEventItem): AlertTimelineEntry {
  const redacted = asRecord(redactValue(event));
  const raw = asRecord(redacted['evidence']);
  const evidence = asRecord(raw['evidence']);
  return {
    at: text(redacted['detectedAt']) ?? '',
    domain: text(redacted['domain']) ?? '',
    severity: text(redacted['severity']) ?? '',
    summary: text(redacted['summary']) ?? '',
    line: text(evidence['line']) ?? text(raw['normalizedQuery']),
  };
}

export function readPriorSuccess(
  rawEvidence: unknown,
): Pick<AlertContext, 'signedInAt' | 'adminAccessAt'> {
  const prior = asRecord(asRecord(asRecord(rawEvidence)['evidence'])['priorSuccess']);
  return { signedInAt: text(prior['signedInAt']), adminAccessAt: text(prior['adminAccessAt']) };
}

export function assembleAlertDetail(
  alert: AlertSearchItem,
  rawEvidence: unknown,
  counts: Pick<AlertContext, 'relatedAlerts' | 'relatedEvents' | 'bans'>,
  timeline: AlertTimelineEntry[] = [],
): AlertDetail {
  return {
    alert: redactValue(alert) as AlertSearchItem,
    evidence: toEvidenceView(rawEvidence),
    query: toQueryView(rawEvidence),
    guidance: getDetectorGuidance(alert.kind),
    context: {
      windowHours: ALERT_CONTEXT_WINDOW_HOURS,
      ...counts,
      ...readPriorSuccess(rawEvidence),
    },
    timeline,
  };
}
