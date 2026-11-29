import { HighlightErrorCode, type HighlightPolicyConfig } from '@claw/shared-types';

import type { HighlightEstimate } from '../../contracts/types/highlight-charge.types';

/** The approved maximum must cover the estimate's high value and stay under the policy's cap. */
export function highlightApprovalError(
  approvedMaxMicroUsd: number,
  estimate: HighlightEstimate,
  config: HighlightPolicyConfig,
): HighlightErrorCode | null {
  if (approvedMaxMicroUsd > config.maxApprovedMaxMicroUsd) {
    return HighlightErrorCode.HIGHLIGHT_APPROVAL_TOO_HIGH;
  }
  return BigInt(approvedMaxMicroUsd) < estimate.highMicroUsd
    ? HighlightErrorCode.HIGHLIGHT_APPROVAL_TOO_LOW
    : null;
}
