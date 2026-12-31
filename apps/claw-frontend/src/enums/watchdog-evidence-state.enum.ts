/** What the watchdog says about the log lines saved for an alert. */
export enum WatchdogEvidenceState {
  NOT_TAKEN = 'not-taken',
  PENDING = 'pending',
  COLLECTING = 'collecting',
  COLLECTED = 'collected',
  PARTIAL = 'partial',
  UNAVAILABLE = 'unavailable',
  SKIPPED = 'skipped',
}
