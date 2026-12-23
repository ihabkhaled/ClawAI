/** Route parts under the global `/api/v1` prefix. */
export const INCIDENT_ROUTE = 'incidents';
export const INCIDENT_KEYS_ROUTE = 'incidents/keys';
export const INCIDENT_OWN_DATA_ROUTE = 'incidents/mine';
export const INCIDENT_ADMIN_ROUTE = 'incidents/admin';

/** The exact path of the batch route. It is signed, and it is the one path whose body is kept as raw bytes. */
export const INCIDENT_EVENTS_PATH = '/api/v1/incidents/events';
export const INCIDENT_EVENTS_METHOD = 'POST';
