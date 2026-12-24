import type { FixRequestState, IncidentSeverity } from '../enums/incident-stored.enum';

/** One sanitized report of the group. Still hostile text: the runner quotes it as data, never as instructions. */
export type FixEvidenceSample = {
  errorCode: string | null;
  toolName: string | null;
  operationClass: string | null;
  stackFingerprint: string | null;
  message: string | null;
  logTail: string | null;
};

/** What the runner is given. No user, installation, key or event id. */
export type FixEvidence = {
  component: string;
  version: string;
  severity: IncidentSeverity;
  count: number;
  samples: FixEvidenceSample[];
};

export type ClaimedFixRequest = {
  id: string;
  claimToken: string;
  leaseSeconds: number;
  attempt: number;
  maxAttempts: number;
  limits: FixRunLimits;
  evidence: FixEvidence;
};

/** What the runner may use at most. Set here, so a runner cannot raise them. */
export type FixRunLimits = {
  maxUsdCents: number;
  memoryMb: number;
  cpus: number;
  maxModelRequests: number;
};

/** `stop` is true once the runner no longer holds a live, wanted claim. */
export type FixHeartbeatView = { stop: boolean };

export type FixClaimView = { fix: ClaimedFixRequest | null };

export type FixResultView = { id: string; state: FixRequestState };

export type FixRequestView = {
  id: string;
  incidentId: string;
  state: FixRequestState;
  attempts: number;
  runnerId: string | null;
  summary: string | null;
  summaryFlagged: boolean;
  changedFiles: string[];
  createdAt: string;
  updatedAt: string;
};
