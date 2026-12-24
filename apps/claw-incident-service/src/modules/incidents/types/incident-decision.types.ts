import type {
  IncidentBudgetOutcome,
  IncidentBudgetScope,
  IncidentNonceOutcome,
} from '../enums/incident-decision.enum';

export type IncidentBudgetDecision =
  | { outcome: IncidentBudgetOutcome.ALLOWED }
  | {
      outcome: IncidentBudgetOutcome.EXCEEDED | IncidentBudgetOutcome.UNAVAILABLE;
      /** Capped by `incident.retryAfterMaxSeconds`, with jitter. At least 1. */
      retryAfterSeconds: number;
      scope: IncidentBudgetScope;
    };

/** Charged first, before the signing key is looked up in the database. */
export type IncidentLookupBudgetInput = { address: string; userId: string };

/** Charged once per request, before the signature is checked. */
export type IncidentRequestBudgetInput = {
  /** From `resolveClientAddress` of `@claw/shared-auth`; never `X-Forwarded-For`. */
  address: string;
  userId: string;
  installationId: string;
  keyId: string;
  isNewAccount: boolean;
};

/** Charged after the batch is parsed, valid or not, so a batch of bad events is not free. */
export type IncidentEventBudgetInput = { userId: string; eventCount: number };

export type IncidentRegistrationBudgetInput = { userId: string; address: string };

export type IncidentNonceInput = { keyId: string; nonce: string; bodySha256: string };

export type IncidentNonceDecision = { outcome: IncidentNonceOutcome };
