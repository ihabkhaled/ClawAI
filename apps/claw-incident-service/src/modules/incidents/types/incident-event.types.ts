import type { IncidentEventDto } from '../dto/incident-event.dto';
import type { IncidentSanitizerFlag } from '../enums/incident-sanitizer-flag.enum';
import type { IncidentQuarantineReason, IncidentTrustStatus } from '../enums/incident-stored.enum';

/** What the sanitizer returns: the only text that may be stored. It never throws; a failure is a quarantine. */
export type SanitizedIncidentText = {
  message: string | null;
  logTail: string | null;
  flags: IncidentSanitizerFlag[];
  trustStatus: IncidentTrustStatus;
  quarantineReason: IncidentQuarantineReason | null;
};

export type IncidentSanitizerInput = {
  message: string | null;
  logTail: string | null;
};

/** Who sent a batch: from the verified token and the stored key row, never from the body. */
export type IncidentSender = {
  userId: string;
  installationId: string;
  keyId: string;
};

/** One event on its way to the store. */
export type IncidentEventToStore = {
  event: IncidentEventDto;
  sender: IncidentSender;
  text: SanitizedIncidentText;
  /** SHA-256 of the event as received, before sanitising: tells a repeat from a change. */
  contentHash: string;
  batchHash: string;
  receivedAt: Date;
  expiresAt: Date;
};

/** What an idempotent insert did. `mismatched` ids are also in `duplicateIds`: the first write won. */
export type IncidentStoreResult = {
  storedIds: string[];
  duplicateIds: string[];
  mismatchedIds: string[];
};

/** `202` body of `POST /incidents/events`. */
export type IncidentBatchReceipt = {
  accepted: number;
  duplicates: number;
};

/** The queue message: ids only. */
export type IncidentStoredMessage = { eventIds: string[] };
