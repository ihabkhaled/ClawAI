/** What an operator sees of a quarantined event. No account, installation or key id. */
export const QUARANTINED_EVENT_SELECT = {
  eventId: true,
  eventType: true,
  receivedAt: true,
  extensionVersion: true,
  toolName: true,
  errorCode: true,
  sanitizedMessage: true,
  logTail: true,
  sanitizerFlags: true,
  quarantineReason: true,
} as const;

/** The audit target of a read of a whole list. */
export const INCIDENT_LIST_AUDIT_TARGET = 'list';

// invariant(db-column): size of incident_audit.target
export const INCIDENT_ADMIN_DENIED_TARGET_MAX = 128;
