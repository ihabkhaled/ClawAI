/** The registry scope of this service: every key it owns starts with `payment.`. */
export const TUNABLE_SETTINGS_SCOPE = 'payment';

/** Audit action written for every change and reset (structured log line, ids and keys only). */
export const TUNABLE_SETTINGS_AUDIT_ACTION = 'settings.changed';
export const TUNABLE_SETTINGS_AUDIT_SERVICE_NAME = 'payment-service';

/** What the history shows as the author of a change whose account was later deleted (erased accounts keep no personal id; the actor id is opaque here, no foreign key). */
export const TUNABLE_SETTINGS_DELETED_ACTOR = 'deleted-account';

/**
 * A key whose name looks like a credential never has its value written to the audit line. The registry
 * holds no secret (rule 76 rule 10), so this is a second lock, not the first.
 */
export const SECRET_LIKE_SETTING_KEY_PATTERN =
  /(secret|token|password|passwd|credential|api_?key|private_?key)/iu;

// invariant(security): bounds one history read so a caller cannot ask the database for the whole audit table in one request
export const TUNABLE_SETTINGS_HISTORY_MAX_LIMIT = 200;
