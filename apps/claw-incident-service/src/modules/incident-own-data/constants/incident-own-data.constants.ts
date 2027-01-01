/** The columns a user sees of an event they sent, plus nothing else. */
export const OWN_INCIDENT_EVENT_SELECT = [
  'eventId',
  'eventType',
  'observedAt',
  'receivedAt',
  'expiresAt',
  'extensionVersion',
  'toolName',
  'errorCode',
  'outcome',
  'sanitizedMessage',
  'logTail',
  'trustStatus',
] as const;

/** The audit target of an action on a whole list. */
export const INCIDENT_OWN_DATA_AUDIT_TARGET = 'list';
