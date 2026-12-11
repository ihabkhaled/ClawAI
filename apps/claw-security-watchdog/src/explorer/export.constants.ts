export const EXPORT_ROW_CAP = 10_000;
export const REPORT_ATTACK_ROWS = 50;
export const REPORT_DEFAULT_RANGE_MS = 7 * 24 * 3_600_000;

export const EXPORT_DATASETS = ['events', 'alerts', 'actions', 'history', 'report'] as const;
export type ExportDataset = (typeof EXPORT_DATASETS)[number];
/** `cef` and `ocsf` are for an outside SIEM and exist for events only. */
export type ExportFormat = 'csv' | 'json' | 'md' | 'cef' | 'ocsf';

export const EXPORT_CONTENT_TYPES: Readonly<Record<ExportFormat, string>> = {
  csv: 'text/csv; charset=utf-8',
  json: 'application/json; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  cef: 'text/plain; charset=utf-8',
  ocsf: 'application/json; charset=utf-8',
};

export const EXPORT_FILE_EXTENSIONS: Readonly<Record<ExportFormat, string>> = {
  csv: 'csv',
  json: 'json',
  md: 'md',
  cef: 'cef',
  ocsf: 'ocsf.json',
};

export const EXPORT_COLUMNS: Readonly<Record<Exclude<ExportDataset, 'report'>, readonly string[]>> =
  {
    events: [
      'id',
      'detectedAt',
      'verdict',
      'outcome',
      'severity',
      'rawSeverity',
      'domain',
      'source',
      'kind',
      'summary',
      'evidence',
    ],
    alerts: [
      'id',
      'createdAt',
      'lastSeenAt',
      'verdict',
      'outcome',
      'severity',
      'status',
      'domain',
      'source',
      'kind',
      'occurrenceCount',
      'acknowledged',
      'acknowledgedAt',
      'explanation',
    ],
    actions: [
      'id',
      'createdAt',
      'domain',
      'actionType',
      'outcome',
      'dryRun',
      'source',
      'target',
      'description',
    ],
    history: ['id', 'at', 'domain', 'state', 'reason', 'severity', 'message'],
  };
