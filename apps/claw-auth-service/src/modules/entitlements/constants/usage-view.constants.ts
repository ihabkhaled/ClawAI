import { PlanFeatureKey } from '../../../generated/prisma';
import { type UsagePlanGate } from '../types/usage-view.types';

/** The features the server opens or shuts by a plan switch; their rule only words the count. */
export const PLAN_GATE_BY_FEATURE: ReadonlyMap<PlanFeatureKey, UsagePlanGate> = new Map<
  PlanFeatureKey,
  UsagePlanGate
>([
  [PlanFeatureKey.COMPARE_MODE, (plan) => plan.allowCompareMode],
  [PlanFeatureKey.JUDGE_MODE, (plan) => plan.allowJudgeMode],
  [PlanFeatureKey.RESEARCH_MODE, (plan) => plan.allowResearchMode],
  [PlanFeatureKey.CRITIC_REVIEW, (plan) => plan.allowCriticReview],
  [PlanFeatureKey.WORKSPACES, (plan) => plan.allowWorkspaces],
  [PlanFeatureKey.MEMORY, (plan) => plan.allowMemory],
  [PlanFeatureKey.CONTEXT_PACKS, (plan) => plan.allowContextPacks],
]);
