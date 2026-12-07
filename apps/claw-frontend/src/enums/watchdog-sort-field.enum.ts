/** Sort columns the service accepts (`sort=`) for the events, history and alert lists. */
export enum WatchdogSortField {
  DETECTED_AT = 'detectedAt',
  AT = 'at',
  SEVERITY = 'severity',
  DOMAIN = 'domain',
  CREATED_AT = 'createdAt',
  LAST_SEEN_AT = 'lastSeenAt',
}
