import type {
  IncidentEventType,
  IncidentOutcome,
  IncidentQuarantineReason,
  IncidentSeverity,
  IncidentState,
  IncidentTrustStatus,
} from '../enums/incident-stored.enum';

export type IncidentPage<T> = { items: T[]; nextCursor: string | null };

/** What a user sees of an event they sent. */
export type OwnIncidentEventView = {
  eventId: string;
  eventType: IncidentEventType;
  observedAt: string;
  receivedAt: string;
  expiresAt: string;
  extensionVersion: string;
  toolName: string | null;
  errorCode: string | null;
  outcome: IncidentOutcome;
  message: string | null;
  logTail: string | null;
  trustStatus: IncidentTrustStatus;
};

/** `DELETE /incidents/mine`. */
export type OwnIncidentDeletionView = { deletedEvents: number };

/** What an operator sees of a group. `count` is null while it is under `incident.smallCountFloor`. */
export type IncidentView = {
  id: string;
  fingerprint: string;
  component: string;
  version: string;
  count: number | null;
  firstSeenAt: string;
  lastSeenAt: string;
  state: IncidentState;
  severity: IncidentSeverity;
  affectedVersions: string[];
};

/** What an operator sees of a quarantined event. No user, installation or key id. */
export type QuarantinedEventView = {
  eventId: string;
  eventType: IncidentEventType;
  receivedAt: string;
  extensionVersion: string;
  toolName: string | null;
  errorCode: string | null;
  message: string | null;
  logTail: string | null;
  flags: string[];
  quarantineReason: IncidentQuarantineReason | null;
};
