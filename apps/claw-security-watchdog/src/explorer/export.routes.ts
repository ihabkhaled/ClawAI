import type { RouteResult } from '../alerting/http/admin-watchdog-alerts.routes';
import { authenticateLiveAdmin } from '../alerting/http/authenticate-admin-request';
import { HttpError } from '../alerting/http/http-error';
import { lookupSessionState, type SessionStateLookup } from '../alerting/http/session-state-lookup';
import { toCef, toOcsf } from '../operations/siem/siem-format';
import { logger } from '../shared/logger';
import { toCsv, toMarkdownReport, type ReportDocument } from './export-format';
import { redactValue } from './export-redact';
import {
  EXPORT_COLUMNS,
  EXPORT_CONTENT_TYPES,
  EXPORT_DATASETS,
  EXPORT_FILE_EXTENSIONS,
  EXPORT_ROW_CAP,
  REPORT_ATTACK_ROWS,
  REPORT_DEFAULT_RANGE_MS,
  type ExportDataset,
  type ExportFormat,
} from './export.constants';
import type { ExplorerEventItem, ExportReaderPort } from './explorer.types';
import {
  parseActionsQuery,
  parseAlertsQuery,
  parseEventsQuery,
  parseHistoryQuery,
  parseRange,
} from './query-params';

interface ExportContent {
  body: string;
  rowCount: number;
  truncated: boolean;
}

type TableDataset = Exclude<ExportDataset, 'report'>;

function allowedFormats(dataset: ExportDataset): readonly ExportFormat[] {
  if (dataset === 'report') return ['json', 'md'];
  return dataset === 'events' ? ['csv', 'json', 'cef', 'ocsf'] : ['csv', 'json'];
}

function parseTarget(params: URLSearchParams): { dataset: ExportDataset; format: ExportFormat } {
  const dataset = EXPORT_DATASETS.find((name) => name === params.get('dataset'));
  if (dataset === undefined) {
    throw new HttpError(
      400,
      'INVALID_QUERY',
      `dataset must be one of: ${EXPORT_DATASETS.join(', ')}`,
    );
  }
  const allowed = allowedFormats(dataset);
  const format = allowed.find((name) => name === params.get('format'));
  if (format === undefined) {
    throw new HttpError(400, 'INVALID_QUERY', `format must be one of: ${allowed.join(', ')}`);
  }
  return { dataset, format };
}

async function readRows(
  dataset: TableDataset,
  params: URLSearchParams,
  reader: ExportReaderPort,
  limit: number,
): Promise<readonly object[]> {
  if (dataset === 'events') return reader.eventRows(parseEventsQuery(params), limit);
  if (dataset === 'alerts') return reader.alertRows(parseAlertsQuery(params), limit);
  if (dataset === 'actions') return reader.actionRows(parseActionsQuery(params), limit);
  return reader.historyRows(parseHistoryQuery(params), limit);
}

function renderTable(
  format: ExportFormat,
  columns: readonly string[],
  rows: readonly Record<string, unknown>[],
  envelope: Record<string, unknown>,
): string {
  if (format === 'csv') return toCsv(columns, rows);
  // `allowedFormats` lets these two through for the events dataset only.
  if (format === 'cef') return toCef(rows as unknown as ExplorerEventItem[]);
  if (format === 'ocsf') return toOcsf(rows as unknown as ExplorerEventItem[]);
  return JSON.stringify({ ...envelope, items: rows });
}

async function buildTable(
  dataset: TableDataset,
  format: ExportFormat,
  params: URLSearchParams,
  reader: ExportReaderPort,
  now: Date,
): Promise<ExportContent> {
  // One row past the cap tells whether anything was left out.
  const found = await readRows(dataset, params, reader, EXPORT_ROW_CAP + 1);
  const truncated = found.length > EXPORT_ROW_CAP;
  const rows = found
    .slice(0, EXPORT_ROW_CAP)
    .map((row) => redactValue(row) as Record<string, unknown>);
  // eslint-disable-next-line security/detect-object-injection -- `dataset` is a validated enum.
  const columns = EXPORT_COLUMNS[dataset];
  const body = renderTable(format, columns, rows, {
    dataset,
    generatedAt: now.toISOString(),
    truncated,
    rowCount: rows.length,
  });
  return { body, rowCount: rows.length, truncated };
}

async function buildReport(
  format: ExportFormat,
  params: URLSearchParams,
  reader: ExportReaderPort,
  now: Date,
): Promise<ExportContent> {
  const range = parseRange(params);
  const to = range.to ?? now;
  const from = range.from ?? new Date(to.getTime() - REPORT_DEFAULT_RANGE_MS);
  const query = parseEventsQuery(
    new URLSearchParams({ from: from.toISOString(), to: to.toISOString() }),
  );
  const data = await reader.report(query, EXPORT_ROW_CAP + 1, REPORT_ATTACK_ROWS);
  const truncated = data.incidents.length > EXPORT_ROW_CAP;
  const report = redactValue({
    generatedAt: now.toISOString(),
    from: from.toISOString(),
    to: to.toISOString(),
    truncated,
    ...data,
    incidents: data.incidents.slice(0, EXPORT_ROW_CAP),
  }) as ReportDocument;
  return {
    body: format === 'md' ? toMarkdownReport(report) : JSON.stringify(report),
    rowCount: report.incidents.length + report.topAttacks.length,
    truncated,
  };
}

/** `yyyymmdd-hhmm` in UTC. */
function fileStamp(now: Date): string {
  const iso = now.toISOString();
  return `${iso.slice(0, 10).replaceAll('-', '')}-${iso.slice(11, 16).replace(':', '')}`;
}

/** `GET /api/admin/watchdog/export` — one dataset (same filters, no paging) or the report, as a file. */
export async function handleExport(
  authorizationHeader: string | undefined,
  params: URLSearchParams,
  reader: ExportReaderPort,
  sessions: SessionStateLookup = lookupSessionState,
  now: () => Date = () => new Date(),
): Promise<RouteResult> {
  const admin = await authenticateLiveAdmin(authorizationHeader, sessions);
  const { dataset, format } = parseTarget(params);
  const filters = new URLSearchParams(params);
  for (const name of ['dataset', 'format', 'page', 'pageSize']) filters.delete(name);
  const at = now();
  const content =
    dataset === 'report'
      ? await buildReport(format, filters, reader, at)
      : await buildTable(dataset, format, filters, reader, at);
  logger.info(
    {
      adminId: admin.id,
      dataset,
      format,
      filters: redactValue(Object.fromEntries(filters)),
      rowCount: content.rowCount,
      truncated: content.truncated,
    },
    'watchdog export',
  );
  return {
    statusCode: 200,
    body: content.body,
    file: {
      // eslint-disable-next-line security/detect-object-injection -- `format` is a validated enum.
      contentType: EXPORT_CONTENT_TYPES[format],
      // eslint-disable-next-line security/detect-object-injection -- `format` is a validated enum.
      filename: `watchdog-${dataset}-${fileStamp(at)}.${EXPORT_FILE_EXTENSIONS[format]}`,
      truncated: content.truncated,
    },
  };
}
