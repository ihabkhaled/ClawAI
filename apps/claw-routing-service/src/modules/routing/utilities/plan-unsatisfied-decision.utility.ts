import { BillingErrorCode } from '@claw/shared-types';

import {
  PLAN_REFUSAL_REASON_TAG,
  PLAN_SUBSTITUTE_FALLBACK_LIMIT,
  PLAN_SUBSTITUTE_REASON_TAG,
} from '../constants/plan-gate.constants';
import { UNAVAILABLE_MODEL, UNAVAILABLE_PROVIDER } from '../constants/routing.constants';
import type { EligibleDeploymentRecord } from '../types/model-deployment.types';
import type { RoutingDecisionResult } from '../types/routing.types';

// What described the rejected pick and would now describe a model that never
// answers: its explanation, its file writer and its rewritten prompt.
function withoutRejectedPick(decision: RoutingDecisionResult): RoutingDecisionResult {
  const copy = { ...decision };
  delete copy.explanation;
  delete copy.fileWriter;
  delete copy.namedModelPrompt;
  return copy;
}

/**
 * No model on the user's plan can answer: an honest refusal with the plan code,
 * and no fallback chain, so nothing off-plan is left for chat-service to dial.
 */
export function buildPlanRefusalDecision(decision: RoutingDecisionResult): RoutingDecisionResult {
  return {
    ...withoutRejectedPick(decision),
    selectedProvider: UNAVAILABLE_PROVIDER,
    selectedModel: UNAVAILABLE_MODEL,
    confidence: 0,
    reasonTags: [...decision.reasonTags, PLAN_REFUSAL_REASON_TAG],
    privacyClass: 'unknown',
    costClass: 'unknown',
    fallbackChain: [],
    routingRefusalCode: BillingErrorCode.MODEL_NOT_ALLOWED_FOR_PLAN,
  };
}

/**
 * The off-plan pick replaced by the best eligible model; the next ones are its
 * fallbacks. `eligible` is already exposed, healthy, on the plan and ranked by
 * modality fit (rule 51). Undefined when nothing is eligible.
 */
export function buildPlanSubstituteDecision(
  decision: RoutingDecisionResult,
  eligible: readonly EligibleDeploymentRecord[],
): RoutingDecisionResult | undefined {
  const [first, ...rest] = eligible;
  if (first === undefined) return undefined;
  return {
    ...withoutRejectedPick(decision),
    selectedProvider: first.provider,
    selectedModel: first.providerModelId,
    reasonTags: [...decision.reasonTags, PLAN_SUBSTITUTE_REASON_TAG],
    privacyClass: 'cloud',
    costClass: 'medium',
    fallbackChain: rest
      .slice(0, PLAN_SUBSTITUTE_FALLBACK_LIMIT)
      .map((entry) => ({ provider: entry.provider, model: entry.providerModelId })),
  };
}
