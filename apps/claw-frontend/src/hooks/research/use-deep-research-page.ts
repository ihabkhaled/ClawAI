import { useSearchParams } from 'next/navigation';

import { DEEP_RESEARCH_BUDGET_QUERY_KEY } from '@/constants/deep-research.constants';
import { useDeepResearchForm } from '@/hooks/research/use-deep-research-form';
import { useDeepResearchJobsList } from '@/hooks/research/use-deep-research-jobs-list';
import { useDeepResearchQueries } from '@/hooks/research/use-deep-research-queries';
import { useDeepResearchRowActions } from '@/hooks/research/use-deep-research-row-actions';
import { useTranslation } from '@/lib/i18n';
import type { UseDeepResearchPageReturn } from '@/types/deep-research.types';
import { allowanceOf } from '@/utilities/deep-research-allowance.utility';
import { budgetFromQuery } from '@/utilities/deep-research-budget.utility';
import { isActiveDeepJob } from '@/utilities/deep-research.utility';

/** Controller for `/deep-research`: the start form and the user's jobs table. */
export function useDeepResearchPage(): UseDeepResearchPageReturn {
  const { t, locale } = useTranslation();
  const searchParams = useSearchParams();
  const { eligibility } = useDeepResearchQueries();
  const list = useDeepResearchJobsList();
  const allowance = allowanceOf(eligibility.data ?? null);
  return {
    t,
    locale,
    eligibility: eligibility.data ?? null,
    allowance,
    isLoading: eligibility.isLoading,
    isError: eligibility.isError,
    form: useDeepResearchForm(
      eligibility.data?.caps?.maxQueries ?? 0,
      allowance,
      budgetFromQuery(searchParams.get(DEEP_RESEARCH_BUDGET_QUERY_KEY)) !== null,
      eligibility.data?.disclosureCheck === true,
    ),
    runningJobId: list.result?.data.find(isActiveDeepJob)?.id ?? null,
    list,
    rowActions: useDeepResearchRowActions(),
  };
}
