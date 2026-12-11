/**
 * Events in the two formats an outside SIEM reads: ArcSight CEF (one line per event) and OCSF 1.3
 * Detection Finding (class 2004) JSON. Rows arrive already redacted by the export route; summaries,
 * paths and user agents are still attacker text, so every CEF field is escaped.
 */
import { isIP } from 'node:net';
import type { ExplorerEventItem } from '../../explorer/explorer.types';
import type { SeverityClass } from '../../explorer/severity.constants';
import { isRecord } from '../../watchers/host/json-guards';

const VENDOR = 'ClawAI';
const PRODUCT = 'Security Watchdog';
const OCSF_VERSION = '1.3.0';

const CEF_SEVERITY: Readonly<Record<SeverityClass, number>> = {
  low: 3,
  medium: 5,
  high: 8,
  critical: 10,
};

const OCSF_SEVERITY: Readonly<Record<SeverityClass, number>> = {
  low: 2,
  medium: 3,
  high: 4,
  critical: 5,
};

/** Line breaks are the only control characters CEF can express; the rest become spaces. */
const OTHER_CONTROLS =
  // eslint-disable-next-line no-control-regex -- stripping control characters is the point.
  /[\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f\u0085\u2028\u2029]/g;

function cefHeader(value: string): string {
  return value
    .replace(OTHER_CONTROLS, ' ')
    .replace(/[\r\n]+/g, ' ')
    .replaceAll('\\', '\\\\')
    .replaceAll('|', '\\|');
}

function cefValue(value: string): string {
  return value
    .replace(OTHER_CONTROLS, ' ')
    .replaceAll('\\', '\\\\')
    .replaceAll('=', '\\=')
    .replaceAll('\r', '\\r')
    .replaceAll('\n', '\\n');
}

interface RequestFacts {
  method?: string;
  path?: string;
  userAgent?: string;
}

function requestFacts(row: ExplorerEventItem): RequestFacts {
  const nested = row.evidence?.['evidence'];
  if (!isRecord(nested)) return {};
  const text = (key: string): string | undefined => {
    // eslint-disable-next-line security/detect-object-injection -- literal keys below.
    const value = nested[key];
    return typeof value === 'string' && value !== '' ? value : undefined;
  };
  const method = text('method');
  const path = text('path');
  const userAgent = text('userAgent');
  return {
    ...(method === undefined ? {} : { method }),
    ...(path === undefined ? {} : { path }),
    ...(userAgent === undefined ? {} : { userAgent }),
  };
}

function cefLine(row: ExplorerEventItem): string {
  const request = requestFacts(row);
  const fields: [string, string | undefined][] = [
    ['rt', String(Date.parse(row.detectedAt))],
    ['externalId', row.id],
    ['cat', row.domain],
    ...(isIP(row.source) === 0
      ? ([
          ['cs1Label', 'source'],
          ['cs1', row.source],
        ] as [string, string][])
      : ([['src', row.source]] as [string, string][])),
    ['cs2Label', 'verdict'],
    ['cs2', row.verdict],
    ['outcome', row.outcome ?? undefined],
    ['requestMethod', request.method],
    ['request', request.path],
    ['requestClientApplication', request.userAgent],
    ['msg', row.summary],
  ];
  const extension = fields
    .filter((field): field is [string, string] => field[1] !== undefined)
    .map(([key, value]) => `${key}=${cefValue(value)}`)
    .join(' ');
  const header = [
    'CEF:0',
    VENDOR,
    PRODUCT,
    '1',
    cefHeader(row.kind ?? 'event'),
    cefHeader(row.summary.slice(0, 512)),
    String(CEF_SEVERITY[row.severity]),
  ].join('|');
  return `${header}|${extension}`;
}

export function toCef(rows: readonly ExplorerEventItem[]): string {
  return rows.map((row) => `${cefLine(row)}\n`).join('');
}

function ocsfEvidence(row: ExplorerEventItem): Record<string, unknown> | null {
  const { method, path, userAgent } = requestFacts(row);
  const evidence = {
    ...(isIP(row.source) === 0 ? {} : { src_endpoint: { ip: row.source } }),
    ...(path === undefined
      ? {}
      : {
          http_request: {
            url: { path },
            ...(method === undefined ? {} : { http_method: method }),
            ...(userAgent === undefined ? {} : { user_agent: userAgent }),
          },
        }),
  };
  return Object.keys(evidence).length === 0 ? null : evidence;
}

export function toOcsfFinding(row: ExplorerEventItem): Record<string, unknown> {
  const evidence = ocsfEvidence(row);
  return {
    category_uid: 2,
    class_uid: 2004,
    activity_id: 1,
    type_uid: 200401,
    time: Date.parse(row.detectedAt),
    severity_id: OCSF_SEVERITY[row.severity],
    status_id: 1,
    message: row.summary,
    metadata: {
      version: OCSF_VERSION,
      uid: row.id,
      product: { name: PRODUCT, vendor_name: VENDOR },
    },
    finding_info: { uid: row.id, title: row.summary, types: [row.kind ?? 'event'] },
    ...(evidence === null ? {} : { evidences: [evidence] }),
    unmapped: {
      domain: row.domain,
      source: row.source,
      verdict: row.verdict,
      outcome: row.outcome,
      stored_severity: row.rawSeverity,
    },
  };
}

export function toOcsf(rows: readonly ExplorerEventItem[]): string {
  return JSON.stringify(rows.map(toOcsfFinding));
}
