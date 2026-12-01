import { useTranslation } from '@/lib/i18n';
import type { UseDeepResearchAdminReturn } from '@/types/deep-research.types';

import { useDeepResearchAdminData } from './use-deep-research-admin-data';
import { useDeepResearchPlanRows } from './use-deep-research-plan-rows';
import { useDeepResearchSettingsDraft } from './use-deep-research-settings-draft';

/** The background research card on the research budgets page: switch, bounds and plan rows. */
export function useDeepResearchAdmin(): UseDeepResearchAdminReturn {
  const { t, locale } = useTranslation();
  const data = useDeepResearchAdminData();
  return {
    t,
    locale,
    view: data.view,
    isError: data.isError,
    isSaving: data.isSaving,
    errorKey: data.errorKey,
    removePlan: data.removePlan,
    ...useDeepResearchSettingsDraft(data),
    ...useDeepResearchPlanRows(data),
  };
}
