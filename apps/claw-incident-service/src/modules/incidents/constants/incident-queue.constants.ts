/** RabbitMQ wiring. The shared module builds the queue `<prefix>.<service>.<pattern>` and its `.dlq`, both with a TTL. */
export const INCIDENT_QUEUE_PREFIX = 'claw.incident';
/** Published after rows are stored. The message carries event ids only, never text: see `IncidentStoredMessage`. */
export const INCIDENT_EVENTS_STORED_PATTERN = 'incident.events.stored';
export const INCIDENT_EVENTS_STORED_QUEUE = 'claw.incident.incident-service.incident.events.stored';
export const INCIDENT_EVENTS_STORED_DLQ =
  'claw.incident.incident-service.incident.events.stored.dlq';
