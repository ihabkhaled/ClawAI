import { HttpError } from '../alerting/http/http-error';
import { ATTACK_OUTCOMES } from '../outcome/attack-outcome.constants';
import { parseSearchTerms } from './search-query';
import { SEVERITY_CLASSES, type SeverityClass } from './severity.constants';
import { VERDICTS, type Verdict } from './verdict.constants';
import type {
  AcknowledgedFilter,
  ActionOutcome,
  ActionsQuery,
  AlertSortField,
  AlertsQuery,
  EventsQuery,
  EventSortField,
  HeartbeatState,
  HistoryQuery,
  HistorySortField,
  InsightsWindow,
  NoiseFilter,
  SortOrder,
} from './explorer.types';
import type { AlertSeverity, AlertStatus } from '../alerting/types/alerting.types';

export const MAX_QUERY_LENGTH = 200;
export const MAX_PAGE_SIZE = 100;
export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE = 10_000;
const MAX_LIST_ITEMS = 20;
/** Long enough for a log file path used as a source. */
const MAX_TOKEN_LENGTH = 256;

const EVENT_SORTS: readonly EventSortField[] = ['detectedAt', 'severity'];
const HISTORY_SORTS: readonly HistorySortField[] = ['at', 'domain', 'severity'];
const STATES: readonly HeartbeatState[] = ['active', 'idle', 'silenced'];
const WINDOWS: readonly InsightsWindow[] = ['24h', '7d', '30d'];
const CATEGORIES = ['threat', 'monitoring-gap'] as const;
const ALERT_SEVERITIES: readonly AlertSeverity[] = ['high', 'low'];
const ALERT_STATUSES: readonly AlertStatus[] = [
  'pending',
  'emailed',
  'digesting',
  'digested',
  'stored',
  'email-failed',
];
const ALERT_SORTS: readonly AlertSortField[] = ['createdAt', 'severity', 'lastSeenAt'];
const ACKNOWLEDGED: readonly AcknowledgedFilter[] = ['false', 'true', 'all'];
const NOISE: readonly NoiseFilter[] = ['exclude', 'only', 'all'];
const ACTION_OUTCOMES: readonly ActionOutcome[] = ['SIMULATED', 'SUCCEEDED', 'FAILED'];
/**
 * Domains, sources (IPv4, IPv6 such as `::1`, names, log file paths) and kinds (joined with `+`). The value is
 * only ever compared exactly, never run as a pattern; `$`, braces, brackets and other operator characters stay out.
 */
const TOKEN_PATTERN = /^[A-Za-z0-9/:][A-Za-z0-9._:@/+-]*$/;
/** Characters of an ISO date or date-time only; the value is then parsed by `Date.parse`. */
const ISO_PATTERN = /^[0-9TZz:.+-]{10,35}$/u;

function bad(code: string, message: string): HttpError {
  return new HttpError(400, code, message);
}

function pick<TValue extends string>(
  params: URLSearchParams,
  name: string,
  allowed: readonly TValue[],
  fallback: TValue,
): TValue {
  const raw = params.get(name);
  if (raw === null || raw === '') return fallback;
  const found = allowed.find((value) => value === raw);
  if (found === undefined) {
    throw bad('INVALID_QUERY', `${name} must be one of: ${allowed.join(', ')}`);
  }
  return found;
}

function parseCsv(params: URLSearchParams, name: string): string[] {
  const raw = params.get(name);
  if (raw === null || raw.trim() === '') return [];
  const parts = raw
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '');
  if (parts.length > MAX_LIST_ITEMS) {
    throw bad('INVALID_QUERY', `${name} accepts at most ${MAX_LIST_ITEMS} values`);
  }
  for (const part of parts) {
    if (part.length > MAX_TOKEN_LENGTH || !TOKEN_PATTERN.test(part)) {
      throw bad('INVALID_QUERY', `${name} has an invalid value`);
    }
  }
  return [...new Set(parts)];
}

function parseEnumList<TValue extends string>(
  params: URLSearchParams,
  name: string,
  allowed: readonly TValue[],
): TValue[] {
  return parseCsv(params, name).map((value) => {
    const found = allowed.find((candidate) => candidate === value);
    if (found === undefined) {
      throw bad('INVALID_QUERY', `${name} must be one or more of: ${allowed.join(', ')}`);
    }
    return found;
  });
}

const parseSeverityList = (params: URLSearchParams): SeverityClass[] =>
  parseEnumList(params, 'severity', SEVERITY_CLASSES);

const parseVerdictList = (params: URLSearchParams): Verdict[] =>
  parseEnumList(params, 'verdict', VERDICTS);

function parseToken(params: URLSearchParams, name: string): string | null {
  const raw = params.get(name);
  if (raw === null || raw.trim() === '') return null;
  const value = raw.trim();
  if (value.length > MAX_TOKEN_LENGTH || !TOKEN_PATTERN.test(value)) {
    throw bad('INVALID_QUERY', `${name} has an invalid value`);
  }
  return value;
}

/** Free text: trimmed, control characters dropped, at most 200 characters (longer is refused, not cut). */
export function parseSearchText(params: URLSearchParams): string | null {
  const raw = params.get('q');
  if (raw === null) return null;
  // eslint-disable-next-line no-control-regex -- stripping control characters is the point.
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  if (cleaned === '') return null;
  if (cleaned.length > MAX_QUERY_LENGTH) {
    throw bad('INVALID_QUERY', `q must be at most ${MAX_QUERY_LENGTH} characters`);
  }
  parseSearchTerms(cleaned); // refuses more than the allowed number of terms.
  return cleaned;
}

function parseDate(params: URLSearchParams, name: string): Date | null {
  const raw = params.get(name);
  if (raw === null || raw === '') return null;
  const parsed = new Date(raw);
  if (!ISO_PATTERN.test(raw) || Number.isNaN(parsed.getTime())) {
    throw bad('INVALID_DATE', `${name} must be an ISO 8601 date`);
  }
  return parsed;
}

export function parseRange(params: URLSearchParams): { from: Date | null; to: Date | null } {
  const from = parseDate(params, 'from');
  const to = parseDate(params, 'to');
  if (from !== null && to !== null && from.getTime() > to.getTime()) {
    throw bad('INVALID_DATE', 'from must not be after to');
  }
  return { from, to };
}

function parsePositiveInt(
  params: URLSearchParams,
  name: string,
  fallback: number,
  max: number,
): number {
  const raw = params.get(name);
  if (raw === null || raw === '') return fallback;
  const value = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < 1 || value > max) {
    throw bad('INVALID_QUERY', `${name} must be an integer between 1 and ${max}`);
  }
  return value;
}

function parsePaging(params: URLSearchParams): {
  page: number;
  pageSize: number;
  order: SortOrder;
} {
  return {
    page: parsePositiveInt(params, 'page', 1, MAX_PAGE),
    pageSize: parsePositiveInt(params, 'pageSize', DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE),
    order: pick<SortOrder>(params, 'order', ['desc', 'asc'], 'desc'),
  };
}

export function parseEventsQuery(params: URLSearchParams): EventsQuery {
  const categoryRaw = params.get('category');
  const category =
    categoryRaw === null || categoryRaw === ''
      ? null
      : pick(params, 'category', CATEGORIES, 'threat');
  const { from, to } = parseRange(params);
  return {
    q: parseSearchText(params),
    severity: parseSeverityList(params),
    verdict: parseVerdictList(params),
    outcome: parseEnumList(params, 'outcome', ATTACK_OUTCOMES),
    domain: parseCsv(params, 'domain'),
    source: parseToken(params, 'source'),
    kind: parseToken(params, 'kind'),
    category,
    from: from === null ? null : from.toISOString(),
    to: to === null ? null : to.toISOString(),
    sort: pick(params, 'sort', EVENT_SORTS, 'detectedAt'),
    ...parsePaging(params),
  };
}

export function parseHistoryQuery(params: URLSearchParams): HistoryQuery {
  const stateRaw = params.get('state');
  const state =
    stateRaw === null || stateRaw === '' ? null : pick(params, 'state', STATES, 'active');
  const { from, to } = parseRange(params);
  return {
    q: parseSearchText(params),
    domain: parseCsv(params, 'domain'),
    state,
    severity: parseSeverityList(params),
    from,
    to,
    sort: pick(params, 'sort', HISTORY_SORTS, 'at'),
    ...parsePaging(params),
  };
}

export function parseAlertsQuery(params: URLSearchParams): AlertsQuery {
  const raw = params.get('acknowledged');
  return {
    q: parseSearchText(params),
    severity: parseEnumList(params, 'severity', ALERT_SEVERITIES),
    status: parseEnumList(params, 'status', ALERT_STATUSES),
    domain: parseCsv(params, 'domain'),
    verdict: parseVerdictList(params),
    outcome: parseEnumList(params, 'outcome', ATTACK_OUTCOMES),
    acknowledged:
      raw === null || raw === '' ? 'false' : pick(params, 'acknowledged', ACKNOWLEDGED, 'false'),
    noise: pick(params, 'noise', NOISE, 'exclude'),
    ...parseRange(params),
    sort: pick(params, 'sort', ALERT_SORTS, 'createdAt'),
    ...parsePaging(params),
  };
}

export function parseActionsQuery(params: URLSearchParams): ActionsQuery {
  return {
    q: parseSearchText(params),
    domain: parseCsv(params, 'domain'),
    outcome: parseEnumList(params, 'outcome', ACTION_OUTCOMES),
    ...parseRange(params),
    ...parsePaging(params),
  };
}

export function parseInsightsWindow(params: URLSearchParams): InsightsWindow {
  return pick(params, 'window', WINDOWS, '24h');
}
