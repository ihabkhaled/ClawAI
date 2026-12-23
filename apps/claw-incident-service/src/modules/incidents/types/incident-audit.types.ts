import type { IncidentAuditAction } from '../enums/incident-audit-action.enum';

/** One audit row. `before` and `after` hold switch values, states and counts; never report text. */
export type IncidentAuditEntry = {
  actorId: string;
  action: IncidentAuditAction;
  /** What was acted on: a config key, a key id, an event id, an incident id, or `list`. */
  target: string;
  before?: string;
  after?: string;
  reason?: string;
};

export type IncidentAuditView = {
  id: string;
  actorId: string | null;
  action: string;
  target: string;
  before: string | null;
  after: string | null;
  reason: string | null;
  at: string;
};
