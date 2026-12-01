import { useTranslation } from '@/lib/i18n';
import type { UseResearchGovernancePageReturn } from '@/types/research-governance.types';

import { useResearchCostReport } from './use-research-cost-report';
import { useResearchGovernance } from './use-research-governance';
import { useResearchPlanLimits } from './use-research-plan-limits';
import { useResearchProviderHealth } from './use-research-provider-health';
import { useResearchSettingsForm } from './use-research-settings-form';

/** Controller for `/research/governance`: depth and budgets, cost, provider health. */
export function useResearchGovernancePage(): UseResearchGovernancePageReturn {
  const { t, locale } = useTranslation();
  const governance = useResearchGovernance();
  return {
    t,
    locale,
    isLoading: governance.isLoading,
    isError: governance.isError,
    settings: useResearchSettingsForm(governance.view),
    plans: useResearchPlanLimits(governance.view),
    costs: useResearchCostReport(),
    health: useResearchProviderHealth(),
  };
}
