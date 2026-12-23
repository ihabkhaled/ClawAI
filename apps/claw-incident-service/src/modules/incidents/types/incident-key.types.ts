import type { InstallationKeyStatus } from '../enums/incident-stored.enum';

/** `GET /incidents/challenge`. */
export type IncidentChallengeView = { challenge: string; expiresAt: string };

/** What a user sees of a key they own. */
export type IncidentKeyView = {
  id: string;
  installationId: string;
  status: InstallationKeyStatus;
  createdAt: string;
  revokedAt: string | null;
};

/** What the ingest needs to check a signature. */
export type IncidentSigningKey = {
  id: string;
  userId: string;
  installationId: string;
  publicKey: string;
  /** True while the account's first key is younger than `incident.newAccountAgeHours`. */
  isNewAccount: boolean;
};
