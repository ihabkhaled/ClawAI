/** The columns a user sees of an event they sent, plus nothing else. */
export const OWN_INCIDENT_EVENT_SELECT = {
  eventId: true,
  eventType: true,
  observedAt: true,
  receivedAt: true,
  expiresAt: true,
  extensionVersion: true,
  toolName: true,
  errorCode: true,
  outcome: true,
  sanitizedMessage: true,
  logTail: true,
  trustStatus: true,
} as const;

/** The audit target of an action on a whole list. */
export const INCIDENT_OWN_DATA_AUDIT_TARGET = 'list';
