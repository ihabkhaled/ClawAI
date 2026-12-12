/** Audit action written for every change and reset (structured log line, ids and keys only). */
export const TUNABLE_SETTINGS_AUDIT_ACTION = 'settings.changed';

/** What the history shows as the author of a change whose account was later deleted (erased accounts keep no personal id; the actor id is opaque here). */
export const TUNABLE_SETTINGS_DELETED_ACTOR = 'deleted-account';

/**
 * A key whose name looks like a credential never has its value written to the audit line. The registry
 * holds no secret (rule 76 rule 10), so this is a second lock, not the first.
 */
export const SECRET_LIKE_SETTING_KEY_PATTERN =
  /(secret|token|password|passwd|credential|api_?key|private_?key)/iu;

// invariant(security): bounds one history read so a caller cannot ask the database for the whole audit table in one request
export const TUNABLE_SETTINGS_HISTORY_MAX_LIMIT = 200;

// invariant(unit): milliseconds per second, to write the loaded-at time as Prometheus wants it
export const TUNABLE_SETTINGS_MS_PER_SECOND = 1000;

/**
 * The part of a metric name a service chooses: `claw_<service>`. The package appends `_settings_*`, so the
 * series names stay the ones the alert rules already match (`claw_payment_settings_invalid_total`).
 */
export const TUNABLE_SETTINGS_METRIC_PREFIX_PATTERN = /^[a-z][a-z0-9_]{0,40}$/u;

/** The route prefix a service picks: lower-case letters, digits, dashes and slashes, starting with a letter. A leading, trailing or doubled slash is refused separately. */
export const TUNABLE_SETTINGS_ROUTE_PREFIX_PATTERN = /^[a-z][a-z0-9/-]{0,127}$/u;

/** Methods of the generated controller that read, and the ones that write: each group gets its own permission decorators. */
export const TUNABLE_SETTINGS_READ_METHODS: readonly string[] = ['list', 'history'];
export const TUNABLE_SETTINGS_WRITE_METHODS: readonly string[] = ['update', 'reset'];

export const TUNABLE_SETTINGS_REASON_REQUIRED_MESSAGE = 'reason is required';
export const TUNABLE_SETTINGS_KEY_PARAM_MESSAGE = 'key must look like <scope>.<name>';

/** The `service` field of the audit line, kept as the class name the log queries already filter on. */
export const TUNABLE_SETTINGS_AUDIT_LOG_CONTEXT = 'TunableSettingsAuditService';
