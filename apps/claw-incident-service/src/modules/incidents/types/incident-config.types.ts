import type { IncidentConfigKey } from '../enums/incident-config-key.enum';

/** One row of `GET /incidents/admin/config`. Every key is listed, also one with no row (`version` 0). */
export type IncidentConfigView = {
  key: IncidentConfigKey;
  value: string;
  version: number;
  updatedBy: string | null;
  updatedAt: string | null;
};

export type IncidentConfigChange = {
  key: IncidentConfigKey;
  /** Stored text: ON, OFF, `*`, or comma-separated user ids. */
  value: string;
  expectedVersion: number;
  reason: string;
  actorId: string;
};
