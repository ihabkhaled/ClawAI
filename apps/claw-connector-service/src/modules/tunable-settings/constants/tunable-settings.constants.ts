/** The registry scope of this service: every key it owns starts with `connector.`. */
export const TUNABLE_SETTINGS_SCOPE = 'connector';

/** The `serviceName` of the audit line written for every settings change. */
export const TUNABLE_SETTINGS_AUDIT_SERVICE_NAME = 'connector-service';

/** Under `/connectors`, which both nginx edges already send to this service. */
export const TUNABLE_SETTINGS_ROUTE_PREFIX = 'connectors/admin/tunable-settings';

/** The Prometheus series prefix of this service: the registry adds `claw_connector_settings_*`. */
export const CONNECTOR_METRICS_PREFIX = 'claw_connector';
