/** The registry scope of this service: every key it owns starts with `file.`. */
export const TUNABLE_SETTINGS_SCOPE = 'file';

/** The `serviceName` of the settings audit line. */
export const TUNABLE_SETTINGS_AUDIT_SERVICE_NAME = 'file-service';

/** `claw_file_settings_*` series, served on the same `GET /api/v1/metrics` as the media series. */
export const TUNABLE_SETTINGS_METRICS_PREFIX = 'claw_file';

/**
 * Under the already-proxied `/api/v1/files` prefix (nginx `location /api/v1/files`), next to the other
 * admin route of this service (`files/admin/transcription-costs`). No new nginx location.
 */
export const TUNABLE_SETTINGS_ROUTE_PREFIX = 'files/admin/tunable-settings';
