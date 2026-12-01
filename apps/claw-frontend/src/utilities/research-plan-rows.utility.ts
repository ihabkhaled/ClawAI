import type {
  ResearchPlanDraft,
  ResearchPlanLimit,
  ResearchPlanOption,
  ResearchPlanRowView,
} from '@/types/research-governance.types';
import { isPlanDraftDirty, planToDraft } from '@/utilities/research-governance.utility';

/** One row per stored limit, named after its billing plan when that list is readable. */
export function researchPlanRows(
  limits: readonly ResearchPlanLimit[],
  plans: readonly ResearchPlanOption[],
  drafts: Readonly<Record<string, ResearchPlanDraft>>,
  savingSlug: string | null,
): ResearchPlanRowView[] {
  const edited = new Map(Object.entries(drafts));
  return limits.map((limit) => {
    const draft = edited.get(limit.planSlug) ?? planToDraft(limit);
    return {
      planSlug: limit.planSlug,
      planName: plans.find((plan) => plan.slug === limit.planSlug)?.name ?? limit.planSlug,
      draft,
      isDirty: isPlanDraftDirty(limit, draft),
      isSaving: savingSlug === limit.planSlug,
    };
  });
}

/** Billing plans that have no research row yet. */
export function addableResearchPlans(
  limits: readonly ResearchPlanLimit[],
  plans: readonly ResearchPlanOption[],
): ResearchPlanOption[] {
  const taken = new Set(limits.map((limit) => limit.planSlug));
  return plans.filter((plan) => !taken.has(plan.slug));
}
