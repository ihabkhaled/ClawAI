import type {
  ResearchClaimCreateInput,
  ResearchClaimEvidenceCreateInput,
} from '../../../generated/prisma';

/** One claim with the edges written with it; `claimId` comes from the parent row. */
export type ResearchClaimRow = Omit<ResearchClaimCreateInput, 'evidence' | 'run'> & {
  runId: string;
  evidence: Array<Omit<ResearchClaimEvidenceCreateInput, 'claim' | 'claimId'>>;
};
