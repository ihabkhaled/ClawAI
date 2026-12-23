import type { IncidentBudgetScope } from '../../incidents/enums/incident-decision.enum';

/** One counter to charge. `subject` is hashed before it reaches Redis. */
export type IncidentBudgetRule = {
  scope: IncidentBudgetScope;
  subject: string;
  cost: number;
  limit: number;
  windowSeconds: number;
};

/** A checked reply of the budget script. `refusedIndex` counts from 1; 0 means every counter was charged. */
export type IncidentBudgetReply = { refusedIndex: number; ttlSeconds: number };

export type IncidentConfigRow = {
  key: string;
  value: string;
  version: number;
  updatedBy: string | null;
  updatedAt: Date;
};

export type IncidentConfigValues = ReadonlyMap<string, string>;

export type IncidentConfigSnapshot = { values: IncidentConfigValues; expiresAt: number };
