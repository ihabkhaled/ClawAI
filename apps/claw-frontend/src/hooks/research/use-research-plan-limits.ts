import { useState } from 'react';

import {
  RESEARCH_GOVERNANCE_INVALID_KEY,
  RESEARCH_NEW_PLAN_LIMIT,
} from '@/constants/research-governance.constants';
import type {
  ResearchGovernanceView,
  ResearchPlanDraft,
  UseResearchPlanLimitsReturn,
} from '@/types/research-governance.types';
import { draftToPlanRequest } from '@/utilities/research-governance.utility';
import { addableResearchPlans, researchPlanRows } from '@/utilities/research-plan-rows.utility';

import { useResearchBillingPlans } from './use-research-billing-plans';
import { useResearchPlanMutations } from './use-research-plan-mutations';

/** The per-plan research limits: one editable row per stored plan, plus adding a billing plan. */
export function useResearchPlanLimits(
  view: ResearchGovernanceView | null,
): UseResearchPlanLimitsReturn {
  const billing = useResearchBillingPlans();
  const [drafts, setDrafts] = useState<Record<string, ResearchPlanDraft>>({});
  const mutations = useResearchPlanMutations((planSlug) =>
    setDrafts((current) =>
      Object.fromEntries(Object.entries(current).filter(([slug]) => slug !== planSlug)),
    ),
  );
  const limits = view?.plans ?? [];
  const rows = researchPlanRows(limits, billing.plans, drafts, mutations.savingSlug);

  return {
    rows,
    addable: addableResearchPlans(limits, billing.plans),
    canListPlans: billing.canList,
    errorKey: mutations.errorKey,
    change: (planSlug, patch) => {
      const row = rows.find((item) => item.planSlug === planSlug);
      if (row !== undefined) {
        mutations.setErrorKey(null);
        setDrafts((current) => ({ ...current, [planSlug]: { ...row.draft, ...patch } }));
      }
    },
    save: (planSlug) => {
      const row = rows.find((item) => item.planSlug === planSlug);
      const body = row === undefined ? null : draftToPlanRequest(row.draft);
      mutations.setErrorKey(body === null ? RESEARCH_GOVERNANCE_INVALID_KEY : null);
      if (body !== null) {
        mutations.save({ planSlug, body });
      }
    },
    remove: (planSlug) => mutations.remove(planSlug),
    add: (planSlug) => mutations.save({ planSlug, body: { ...RESEARCH_NEW_PLAN_LIMIT } }),
  };
}
