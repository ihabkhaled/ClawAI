/** `format=` of `GET /admin/watchdog/export`; the report is offered as md or json only. */
export enum WatchdogExportFormat {
  CSV = 'csv',
  JSON = 'json',
  MARKDOWN = 'md',
  /** Events only: for an outside SIEM. */
  CEF = 'cef',
  OCSF = 'ocsf',
}
