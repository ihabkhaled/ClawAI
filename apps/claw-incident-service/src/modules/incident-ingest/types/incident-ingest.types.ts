import type { IncidentBudgetScope } from '../../incidents/enums/incident-decision.enum';

/** What the intake reads from an HTTP request. `body` is the Buffer of received bytes, or nothing for a wrong type. */
export type IncidentIngestRequest = {
  userId: string;
  method: string;
  /** Path AND query string, exactly as sent. */
  originalUrl: string;
  headers: Record<string, string | string[] | undefined>;
  socketAddress: string | undefined;
  body: unknown;
};

export type StrictJsonResult = { ok: true; value: unknown } | { ok: false };

export type IncidentRefusalDetail = {
  retryAfterSeconds?: number;
  scope?: IncidentBudgetScope;
};
