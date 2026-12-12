/**
 * The series payment-service writes on `GET /api/v1/metrics` for the settings registry (ADR-295 addendum). The only
 * labels are a registry key (a fixed list that ships with the code), the key's danger level (a three-value
 * enum) and the loaded-table fingerprint (a hash of `key:version` pairs). A value of a setting is never a
 * label, a sample or a log field (rules/19, rule 76).
 */
export const SETTINGS_METRIC_NAMES = {
  invalid: 'claw_payment_settings_invalid_total',
  invalidKeys: 'claw_payment_settings_invalid_keys',
  loadFailures: 'claw_payment_settings_load_failures_total',
  staleSeconds: 'claw_payment_settings_stale_seconds',
  changes: 'claw_payment_settings_changes_total',
  loadedInfo: 'claw_payment_settings_loaded_info',
  loadedRows: 'claw_payment_settings_loaded_rows',
  loadedMaxVersion: 'claw_payment_settings_loaded_max_version',
  loadedTimestamp: 'claw_payment_settings_loaded_timestamp_seconds',
} as const;
