/** What kind of work the tool or model was doing. Contract v1: values are wire-stable. */
export enum IncidentOperationClass {
  READ = 'READ',
  WRITE = 'WRITE',
  EXECUTE = 'EXECUTE',
  NETWORK = 'NETWORK',
  MODEL = 'MODEL',
  OTHER = 'OTHER',
}

/** How long the operation took, as a bucket: the exact time is never sent. */
export enum IncidentElapsedBucket {
  UNDER_1S = 'UNDER_1S',
  FROM_1S_TO_10S = 'FROM_1S_TO_10S',
  FROM_10S_TO_60S = 'FROM_10S_TO_60S',
  FROM_1M_TO_10M = 'FROM_1M_TO_10M',
  OVER_10M = 'OVER_10M',
}

/** What the harness reports about its own recovery. It never lowers the server's severity. */
export enum IncidentRecoveryResult {
  NOT_ATTEMPTED = 'NOT_ATTEMPTED',
  RECOVERED = 'RECOVERED',
  FAILED = 'FAILED',
}

/** What the user agreed to send. */
export enum IncidentConsentCategory {
  DIAGNOSTICS = 'DIAGNOSTICS',
  DIAGNOSTICS_WITH_LOG_TAIL = 'DIAGNOSTICS_WITH_LOG_TAIL',
}
