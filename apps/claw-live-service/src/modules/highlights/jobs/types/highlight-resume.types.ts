import type { HighlightJob } from '../../../../generated/prisma';
import type { HighlightResumeBody } from './highlight-job-requests.types';

export type HighlightResumeCheck = {
  job: Pick<
    HighlightJob,
    | 'status'
    | 'policyVersion'
    | 'sourceExpiresAt'
    | 'approvedMaxMicroUsd'
    | 'chargedMicroUsd'
    | 'pauseReason'
  >;
  body: HighlightResumeBody;
  maxApprovedMaxMicroUsd: number;
  now: Date;
};
