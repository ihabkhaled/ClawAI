import type { DeepResearchEvidence } from '@claw/shared-types';

import { DEEP_RESEARCH_BASE_PRICE_POLICY } from '../constants/deep-research.constants';

/**
 * True when the job's price rule lets a report be written only with a funding grant. No grant can be issued or checked
 * yet, so true means the writer must refuse before it calls a model.
 */
export function needsFundingGrant(
  evidence: Pick<DeepResearchEvidence, 'pricePolicyVersion'>,
): boolean {
  return (
    (evidence.pricePolicyVersion ?? DEEP_RESEARCH_BASE_PRICE_POLICY) >
    DEEP_RESEARCH_BASE_PRICE_POLICY
  );
}
