import type { Prisma } from '../../../generated/prisma';
import type { OWN_INCIDENT_EVENT_SELECT } from '../constants/incident-own-data.constants';

export type OwnIncidentEventRow = Prisma.IncidentEventGetPayload<{
  select: typeof OWN_INCIDENT_EVENT_SELECT;
}>;

export type OwnIncidentPosition = { eventId: string; receivedAt: Date };

/** Runs inside the delete transaction, so the audit row and the delete stand or fall together. */
export type OwnIncidentDeletionAudit = (
  transaction: Prisma.TransactionClient,
  deletedEvents: number,
) => Promise<void>;
