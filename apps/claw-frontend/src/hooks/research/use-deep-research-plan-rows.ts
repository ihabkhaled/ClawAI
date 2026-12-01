import { useState } from 'react';

import type {
  DeepResearchPlanDraft,
  UseDeepResearchAdminDataReturn,
  UseDeepResearchPlanRowsReturn,
} from '@/types/deep-research.types';
import {
  addableDeepResearchPlans,
  deepResearchPlanRows,
} from '@/utilities/deep-research-plan.utility';
import { planRequestOf } from '@/utilities/deep-research.utility';

import { useResearchBillingPlans } from './use-research-billing-plans';

/** One editable row per stored plan; a new row starts at 0 jobs, which keeps it off. */
export function useDeepResearchPlanRows(
  data: UseDeepResearchAdminDataReturn,
): UseDeepResearchPlanRowsReturn {
  const billing = useResearchBillingPlans();
  const [edits, setEdits] = useState<Record<string, DeepResearchPlanDraft>>({});
  const plans = data.view?.plans ?? [];
  const rows = deepResearchPlanRows(plans, billing.plans, edits);
  const defaults = data.view?.planDefaults ?? null;
  return {
    rows,
    addable: addableDeepResearchPlans(plans, billing.plans),
    changePlan: (slug, patch) => {
      const row = rows.find((item) => item.planSlug === slug);
      if (row !== undefined) {
        setEdits((current) => ({ ...current, [slug]: { ...row.draft, ...patch } }));
      }
    },
    savePlan: (slug) => {
      const row = rows.find((item) => item.planSlug === slug);
      data.savePlan(slug, row === undefined ? null : planRequestOf(row.draft), () =>
        setEdits((current) =>
          Object.fromEntries(Object.entries(current).filter(([key]) => key !== slug)),
        ),
      );
    },
    addPlan: (slug) => data.savePlan(slug, defaults, () => undefined),
  };
}
