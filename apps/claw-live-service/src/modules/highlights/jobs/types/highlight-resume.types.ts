import type { HighlightErrorCode } from '@claw/shared-types';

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
  /** The token-window refusal for this caller now (ADR-257), or null when there is room. */
  tokenGateError: HighlightErrorCode | null;
};
