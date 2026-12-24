/** The registry scope of this service: every key it owns starts with `incident.`. */
export const TUNABLE_SETTINGS_SCOPE = 'incident';

/** The `serviceName` of the audit line written for every settings change. */
export const TUNABLE_SETTINGS_AUDIT_SERVICE_NAME = 'incident-service';

/** The route of the admin settings API. Under `incidents/` so the one nginx location covers it. */
export const TUNABLE_SETTINGS_ROUTE_PREFIX = 'incidents/admin/tunable-settings';

/** The Prometheus series prefix of this service: the registry adds `claw_incident_settings_*`. */
export const INCIDENT_METRICS_PREFIX = 'claw_incident';
