/**
 * The registry scope of this service: every key it owns starts with `research.`. A scope is lowercase letters,
 * digits and hyphens (`SETTING_SCOPE_PATTERN` in `@claw/shared-settings`).
 */
export const TUNABLE_SETTINGS_SCOPE = 'research';

/** The `serviceName` of the `settings.changed` audit line. */
export const TUNABLE_SETTINGS_AUDIT_SERVICE_NAME = 'research-service';

/**
 * The admin route prefix (no leading slash). nginx must send `/api/v1/admin/research` to this service: without that
 * location the generic `/api/v1/admin` prefix sends it to auth-service, which has no such route.
 */
export const TUNABLE_SETTINGS_ROUTE_PREFIX = 'admin/research/tunable-settings';

/** The metric prefix: the registry series become `claw_research_settings_*`. */
export const TUNABLE_SETTINGS_METRICS_PREFIX = 'claw_research';
