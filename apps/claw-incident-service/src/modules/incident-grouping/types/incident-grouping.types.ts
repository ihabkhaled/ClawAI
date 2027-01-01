import type { IncidentEvent } from '../../../generated/prisma';
import type { IncidentOutcome, IncidentSeverity } from '../../incidents/enums/incident-stored.enum';
import type { PlainTextRow } from '../../incidents/types/incident-row.types';
import type { INCIDENT_GROUPING_SELECT } from '../constants/incident-grouping.constants';

export type IncidentGroupingEvent = PlainTextRow<
  Pick<IncidentEvent, (typeof INCIDENT_GROUPING_SELECT)[number]>
>;

/** What makes two events the same incident. */
export type IncidentGroupIdentity = {
  fingerprint: string;
  component: string;
  version: string;
};

/** Where an event is counted. `incident` is null for a SUCCESS: it opens no incident. */
export type IncidentPlacement = {
  incident: IncidentGroupIdentity | null;
  /** Counter key of the event type and version, shared by successes and failures: the base of a success rate. */
  feature: string;
};

/** The events of one message that share a placement, an outcome and a UTC day: one transaction. */
export type IncidentGroup = IncidentPlacement & {
  eventIds: string[];
  outcome: IncidentOutcome;
  /** Midnight UTC of the day the server received them. */
  day: Date;
  severity: IncidentSeverity;
  firstSeenAt: Date;
  lastSeenAt: Date;
};

/** Where the re-queue scan stopped. */
export type IncidentScanPosition = { eventId: string; receivedAt: Date };

export type IncidentSweepReport = {
  purgedEvents: number;
  purgedCounters: number;
  purgedIncidents: number;
  purgedKeys: number;
  requeuedEvents: number;
};
