import type { FixRequest } from '../../../generated/prisma';
import type { FixRequestState, IncidentSeverity } from '../../incidents/enums/incident-stored.enum';

export type FixCandidateRules = {
  minOccurrences: number;
  severities: IncidentSeverity[];
  scanLimit: number;
};

export type FixClaimInput = {
  id: string;
  runnerId: string;
  claimTokenHash: string;
  claimExpiresAt: Date;
};

export type FixSpendInput = {
  day: string;
  cents: number;
  dailyCapCents: number;
};

export type FixResultInput = {
  id: string;
  claimTokenHash: string;
  now: Date;
  state: FixRequestState;
  summary: string | null;
  summaryFlagged: boolean;
  changedFiles: string[];
};

export type FixReviewInput = {
  id: string;
  actorId: string;
  from: FixRequestState[];
  to: FixRequestState;
  reason: string;
};

/** A waiting request together with the enrolled accounts whose reports may be shown for it. */
export type EligibleFixRequest = { request: FixRequest; reporters: string[] };
