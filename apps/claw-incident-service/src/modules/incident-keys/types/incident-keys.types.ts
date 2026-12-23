import type { InstallationKeyStatus } from '../../incidents/enums/incident-stored.enum';
import type { IncidentKeyWriteOutcome } from '../enums/incident-key-write-outcome.enum';

export type IncidentKeyRow = {
  id: string;
  userId: string;
  installationId: string;
  publicKey: string;
  status: InstallationKeyStatus;
  createdAt: Date;
  graceEndsAt: Date | null;
  revokedAt: Date | null;
};

export type IncidentKeyWriteResult =
  | { outcome: IncidentKeyWriteOutcome.STORED; key: IncidentKeyRow }
  | {
      outcome:
        | IncidentKeyWriteOutcome.LIMIT_REACHED
        | IncidentKeyWriteOutcome.CONFLICT
        | IncidentKeyWriteOutcome.NOT_ACTIVE;
    };

export type IncidentKeyRegistration = {
  userId: string;
  installationId: string;
  publicKey: string;
  maxActiveKeys: number;
};

export type IncidentKeyRotation = {
  userId: string;
  keyId: string;
  newPublicKey: string;
  graceEndsAt: Date;
};

/** The parts of an HTTP request that say where it came from. */
export type IncidentRequestOrigin = {
  headers: Record<string, string | string[] | undefined>;
  socket: { remoteAddress?: string | undefined };
};
