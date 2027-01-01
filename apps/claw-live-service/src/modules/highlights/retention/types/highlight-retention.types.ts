import type {
  HighlightAssetKind,
  HighlightJob,
  HighlightJobStatus,
} from '../../../../generated/prisma';
import type { HighlightJobCondition } from '../../contracts/types/highlight-result-retention.types';

export type HighlightPurgeCandidate = {
  id: string;
  status: HighlightJobStatus;
  generation: number;
};

export type HighlightPurgeAsset = {
  kind: HighlightAssetKind;
  relativePath: string;
};

/** One result file the wipe has to delete. */
export type HighlightResultFile = {
  id: string;
  relativePath: string;
};

export type HighlightDueAsset = {
  id: string;
  jobId: string;
  relativePath: string;
};

/** The retention of the ACTIVE policy, as the moments before which things are old. */
export type HighlightRetentionCutoffs = {
  now: Date;
  /** Null when the policy cannot be read: nothing is then removed on a guess. */
  sourceEndedBefore: Date | null;
  clipsEndedBefore: Date | null;
  jobsEndedBefore: Date | null;
};

/** What the database knows about a job directory found on a volume. */
export type HighlightDirectoryFacts = {
  /** Jobs that were deleted: their directories must not exist. */
  tombstonedIds: string[];
  /** Ended jobs whose source retention is over. */
  sourceExpiredIds: string[];
  /** Live jobs and the lease generation that may still be writing in their directory. */
  activeGenerations: Map<string, number>;
};

export type HighlightSweepStep = {
  name: string;
  run: () => Promise<number>;
};

/** What the job must still be for a purge to take it. */
export type HighlightPurgeFence =
  Partial<Pick<HighlightJob, 'userId' | 'status' | 'generation'>> | HighlightJobCondition;
