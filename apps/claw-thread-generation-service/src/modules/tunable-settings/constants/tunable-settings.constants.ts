/**
 * The registry scope of this service: every key it owns starts with `thread-generation.`. A scope is lowercase
 * letters, digits and hyphens (`SETTING_SCOPE_PATTERN` in `@claw/shared-settings`), so it is not camelCase.
 */
export const TUNABLE_SETTINGS_SCOPE = 'thread-generation';

/** The `serviceName` of the `settings.changed` audit line. */
export const TUNABLE_SETTINGS_AUDIT_SERVICE_NAME = 'thread-generation-service';

/** The admin route prefix (no leading slash); nginx must send `/api/v1/admin/thread-generation` to this service. */
export const TUNABLE_SETTINGS_ROUTE_PREFIX = 'admin/thread-generation/tunable-settings';
