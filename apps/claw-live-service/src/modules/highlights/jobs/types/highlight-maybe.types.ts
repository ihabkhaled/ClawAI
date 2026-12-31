import type { HighlightErrorCode } from '@claw/shared-types';

import type {
  HighlightCandidate,
  HighlightClipCreateInput,
  HighlightJob,
} from '../../../../generated/prisma';
import type {
  HIGHLIGHT_MAYBE_CANDIDATE_COLUMNS,
  HIGHLIGHT_MAYBE_JOB_COLUMNS,
} from '../constants/highlight-maybe.constants';
import type { HighlightPlanUsage } from './highlight-job-records.types';

export type HighlightMaybeJobRow = Pick<HighlightJob, (typeof HIGHLIGHT_MAYBE_JOB_COLUMNS)[number]>;

export type HighlightMaybeCandidateRow = Pick<
  HighlightCandidate,
  (typeof HIGHLIGHT_MAYBE_CANDIDATE_COLUMNS)[number]
>;

/** The part of a vote a maybe shows and is explained by. */
export type HighlightMaybeVoteRow = {
  candidateId: string;
  score: number;
  comment: string | null;
};

export type HighlightMaybeRange = {
  startMs: number;
  endMs: number;
};

/** Everything the pick rules read, taken inside the pick's transaction. */
export type HighlightMaybeFacts = {
  job: HighlightMaybeJobRow;
  usage: HighlightPlanUsage;
  /** Clips of the job that are not deleted. */
  liveClips: number;
  /** The candidate is still an unpicked maybe. */
  isMaybe: boolean;
};

/** The pick rules' answer: why not, or the approved maximum the job runs under from now on. */
export type HighlightMaybeDecision =
  | { allowed: false; errorCode: HighlightErrorCode }
  | { allowed: true; approvedMaxMicroUsd: bigint };

export type HighlightMaybePickRequest = {
  userId: string;
  jobId: string;
  candidateId: string;
  /** Called inside the transaction with the facts it took. */
  decide: (facts: HighlightMaybeFacts) => HighlightMaybeDecision;
  /** The clip's fixed fields (everything but its rank), built from the candidate. */
  build: (
    candidate: HighlightMaybeCandidateRow,
    votes: HighlightMaybeVoteRow[],
    rank: number,
  ) => HighlightMaybeClipData;
};

export type HighlightMaybeClipData = {
  startMs: number;
  endMs: number;
  category: HighlightMaybeCandidateRow['category'];
  title: string;
  description: string;
  tags: string;
  language: string;
  explanation: NonNullable<HighlightClipCreateInput['explanation']>;
};

export type HighlightMaybePickResult =
  | { kind: 'PICKED'; clipId: string; created: boolean }
  | { kind: 'REFUSED'; errorCode: HighlightErrorCode };
