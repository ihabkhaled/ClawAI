import type { IncidentEvent } from '../../../generated/prisma';
import type { PrismaSession } from '../../../generated/prisma/client';
import type { PlainTextRow } from '../../incidents/types/incident-row.types';
import type { OWN_INCIDENT_EVENT_SELECT } from '../constants/incident-own-data.constants';

export type OwnIncidentEventRow = PlainTextRow<
  Pick<IncidentEvent, (typeof OWN_INCIDENT_EVENT_SELECT)[number]>
>;

export type OwnIncidentPosition = { eventId: string; receivedAt: Date };

/** Runs inside the delete transaction, so the audit row and the delete stand or fall together. */
export type OwnIncidentDeletionAudit = (
  transaction: PrismaSession,
  deletedEvents: number,
) => Promise<void>;
