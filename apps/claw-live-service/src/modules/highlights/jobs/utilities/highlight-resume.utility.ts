import { HighlightErrorCode } from '@claw/shared-types';

import { HighlightJobStatus, HighlightPauseReason } from '../../../../generated/prisma';
import type { HighlightResumeCheck } from '../types/highlight-resume.types';

/**
 * Why a paused job may not resume, or null. The approval may never go down; a job paused on its
 * approved maximum needs a higher one. The echoed version is the one the job is priced under.
 */
export function highlightResumeError(check: HighlightResumeCheck): HighlightErrorCode | null {
  const { job, body, maxApprovedMaxMicroUsd } = check;
  if (job.status !== HighlightJobStatus.PAUSED_CREDITS) {
    return HighlightErrorCode.HIGHLIGHT_INVALID_STATE;
  }
  if (body.policyVersion !== job.policyVersion) {
    return HighlightErrorCode.HIGHLIGHT_POLICY_CHANGED;
  }
  if (job.sourceExpiresAt !== null && job.sourceExpiresAt.getTime() <= check.now.getTime()) {
    return HighlightErrorCode.HIGHLIGHT_SOURCE_EXPIRED;
  }
  // At the monthly usage limit no job resumes, whatever paused it: its next step would be refused.
  if (check.tokenGateError === HighlightErrorCode.HIGHLIGHT_PLAN_USAGE_LIMIT_REACHED) {
    return check.tokenGateError;
  }
  // A job paused on the token allowance waits for room, and only that reason does (ADR-257).
  if (job.pauseReason === HighlightPauseReason.TOKENS && check.tokenGateError !== null) {
    return check.tokenGateError;
  }
  const approved = BigInt(body.approvedMaxMicroUsd);
  const raiseNeeded = job.pauseReason === HighlightPauseReason.APPROVED_CAP;
  if (
    approved < job.approvedMaxMicroUsd ||
    approved < job.chargedMicroUsd ||
    (raiseNeeded && approved === job.approvedMaxMicroUsd)
  ) {
    return HighlightErrorCode.HIGHLIGHT_APPROVAL_TOO_LOW;
  }
  // A job already approved above a since-lowered cap may keep its approval, never raise it.
  const raised = approved > job.approvedMaxMicroUsd;
  return raised && body.approvedMaxMicroUsd > maxApprovedMaxMicroUsd
    ? HighlightErrorCode.HIGHLIGHT_APPROVAL_TOO_HIGH
    : null;
}
