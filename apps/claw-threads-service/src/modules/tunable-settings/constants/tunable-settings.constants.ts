/** The registry scope of this service: every key it owns starts with `threads.`. */
export const TUNABLE_SETTINGS_SCOPE = 'threads';

/** The `serviceName` of the audit line written for every settings change. */
export const TUNABLE_SETTINGS_AUDIT_SERVICE_NAME = 'threads-service';

/** The route of the admin settings API (under the global `api/v1` prefix). */
export const TUNABLE_SETTINGS_ROUTE_PREFIX = 'admin/threads/tunable-settings';

/** The Prometheus series prefix of this service: the registry adds `claw_threads_settings_*`. */
export const THREADS_METRICS_PREFIX = 'claw_threads';
