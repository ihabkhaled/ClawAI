import { DEEP_RESEARCH_FREE_PLAN } from '@/constants/deep-research.constants';
import type {
  DeepResearchPlan,
  DeepResearchPlanDraft,
  DeepResearchPlanRow,
  NamedBillingPlan,
} from '@/types/deep-research.types';

import { planDraftOf } from './deep-research.utility';

export function deepResearchPlanRows(
  plans: readonly DeepResearchPlan[],
  billing: readonly NamedBillingPlan[],
  edits: Readonly<Record<string, DeepResearchPlanDraft>>,
): DeepResearchPlanRow[] {
  return plans.map((plan) => {
    const edit = Object.entries(edits).find(([slug]) => slug === plan.planSlug)?.[1];
    return {
      planSlug: plan.planSlug,
      planName: billing.find((item) => item.slug === plan.planSlug)?.name ?? plan.planSlug,
      draft: edit ?? planDraftOf(plan),
      isDirty: edit !== undefined,
    };
  });
}

/** Billing plans without a row yet. Free can never have one. */
export function addableDeepResearchPlans(
  plans: readonly DeepResearchPlan[],
  billing: readonly NamedBillingPlan[],
): NamedBillingPlan[] {
  return billing.filter(
    (item) =>
      item.slug !== DEEP_RESEARCH_FREE_PLAN && !plans.some((plan) => plan.planSlug === item.slug),
  );
}
