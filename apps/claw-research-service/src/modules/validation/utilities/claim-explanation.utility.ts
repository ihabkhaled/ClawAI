import {
  CLAIM_EXPLANATION_CONTRADICT,
  CLAIM_EXPLANATION_COPIES,
  CLAIM_EXPLANATION_HIGH,
  CLAIM_EXPLANATION_MODEL_MATCHES,
  CLAIM_EXPLANATION_MODEL_STATUS,
  CLAIM_EXPLANATION_REFUTATION,
  CLAIM_EXPLANATION_STATUS,
  CLAIM_EXPLANATION_SUPPORT,
} from '../constants/claim-explanation.constants';
import type { EvidenceStatus } from '../enums/evidence-status.enum';
import type { ClaimExplanationParams } from '../types/validation.types';

/** One plain sentence that says why a claim has its status: counts, never a bare number. */
export function claimExplanationOf(status: EvidenceStatus, params: ClaimExplanationParams): string {
  const parts = [
    CLAIM_EXPLANATION_SUPPORT.replace('{COUNT}', String(params.independentSupport)),
    ...(params.hasHighCredibility ? [CLAIM_EXPLANATION_HIGH] : []),
    ...(params.independentContradict > 0
      ? [CLAIM_EXPLANATION_CONTRADICT.replace('{COUNT}', String(params.independentContradict))]
      : []),
    ...(params.copiesNotCounted > 0
      ? [CLAIM_EXPLANATION_COPIES.replace('{COUNT}', String(params.copiesNotCounted))]
      : []),
    ...(params.modelMatches > 0
      ? [CLAIM_EXPLANATION_MODEL_MATCHES.replace('{COUNT}', String(params.modelMatches))]
      : []),
  ];
  const leads = params.modelMatches > 0 ? CLAIM_EXPLANATION_MODEL_STATUS : CLAIM_EXPLANATION_STATUS;
  const lead = params.refutationWording
    ? CLAIM_EXPLANATION_REFUTATION
    : (leads.get(status) ?? CLAIM_EXPLANATION_STATUS.get(status) ?? '');
  return `${lead} ${parts.join('; ')}.`;
}
