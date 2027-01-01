import type { IncidentEvent } from '../../../generated/prisma';
import type { PrismaSession } from '../../../generated/prisma/client';
import type {
  IncidentQuarantineReason,
  IncidentTrustStatus,
} from '../../incidents/enums/incident-stored.enum';
import type { SanitizedIncidentText } from '../../incidents/types/incident-event.types';
import type { PlainTextRow } from '../../incidents/types/incident-row.types';
import type { QUARANTINED_EVENT_SELECT } from '../constants/incident-admin.constants';

export type QuarantinedEventRow = PlainTextRow<
  Pick<IncidentEvent, (typeof QUARANTINED_EVENT_SELECT)[number]>
>;

export type QuarantinePosition = { eventId: string; receivedAt: Date };

/** What the second check decided. `text` replaces the stored text whether or not the event is released. */
export type QuarantineDecision = {
  eventId: string;
  text: Omit<SanitizedIncidentText, 'flags'> & { flags: string[] };
  audit: (transaction: PrismaSession) => Promise<void>;
};

/** `POST /incidents/admin/quarantine/:eventId/release`. QUARANTINED means the second check refused it again. */
export type QuarantineReleaseView = {
  eventId: string;
  trustStatus: IncidentTrustStatus;
  quarantineReason: IncidentQuarantineReason | null;
};
