export enum WatchdogEvidenceReason {
  NOT_CONFIGURED = 'not-configured',
  SERVICE_UNREACHABLE = 'service-unreachable',
  TIMEOUT = 'timeout',
  BAD_RESPONSE = 'bad-response',
  HOURLY_CAP = 'hourly-cap',
  TOO_OLD = 'too-old',
  STORE_ERROR = 'store-error',
}
