import { useTranslation } from '@/lib/i18n';
import type { UseDeepResearchPageReturn } from '@/types/deep-research.types';

import { useDeepResearchActions } from './use-deep-research-actions';
import { useDeepResearchForm } from './use-deep-research-form';
import { useDeepResearchQueries } from './use-deep-research-queries';

/** Controller for `/deep-research`. */
export function useDeepResearchPage(): UseDeepResearchPageReturn {
  const { t, locale } = useTranslation();
  const { eligibility, jobs, detail, select } = useDeepResearchQueries();
  return {
    t,
    locale,
    eligibility: eligibility.data ?? null,
    isLoading: eligibility.isLoading || jobs.isLoading,
    isError: eligibility.isError || jobs.isError,
    jobs: jobs.data ?? [],
    selected: detail.data ?? null,
    select,
    form: useDeepResearchForm(eligibility.data?.caps?.maxQueries ?? 0, select),
    actions: useDeepResearchActions(),
  };
}
