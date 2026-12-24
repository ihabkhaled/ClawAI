/** Counter names. The exporter renders each as `claw_incident_<name>_total`. */
export enum IncidentMetric {
  BATCHES_ACCEPTED = 'batches_accepted',
  EVENTS_STORED = 'events_stored',
  EVENTS_DUPLICATE = 'events_duplicate',
  EVENTS_MISMATCHED = 'events_mismatched',
  EVENTS_QUARANTINED = 'events_quarantined',
  EVENTS_GROUPED = 'events_grouped',
  EVENTS_PURGED = 'events_purged',
  /** Label `reason`: an IncidentRefusalReason, plus the budget scope for a budget refusal. */
  REFUSALS = 'refusals',
  KEYS_REGISTERED = 'keys_registered',
  QUEUE_PUBLISH_FAILED = 'queue_publish_failed',
}

/** Why a request was refused. Internal: metrics only, the caller always gets the same 401 text. */
export enum IncidentRefusalReason {
  DISABLED = 'disabled',
  /** The uploads switch is OFF: the extension may not send. Same answer as DISABLED; only the metric tells them apart. */
  UPLOADS_OFF = 'uploads_off',
  NOT_ENROLLED = 'not_enrolled',
  TOO_LARGE = 'too_large',
  MEDIA_TYPE = 'media_type',
  BUDGET = 'budget',
  HEADERS = 'headers',
  UNKNOWN_KEY = 'unknown_key',
  STALE = 'stale',
  SIGNATURE = 'signature',
  NONCE_REUSED = 'nonce_reused',
  SCHEMA = 'schema',
  UNAVAILABLE = 'unavailable',
  CHALLENGE = 'challenge',
}
