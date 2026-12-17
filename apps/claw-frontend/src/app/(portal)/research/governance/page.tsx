'use client';

import { LoadingSpinner } from '@/components/common/loading-spinner';
import { PageHeader } from '@/components/common/page-header';
import { DeepResearchAdminMovedCard } from '@/components/research/deep/deep-research-admin-moved-card';
import { ResearchCostCard } from '@/components/research/governance/research-cost-card';
import { ResearchDepthCard } from '@/components/research/governance/research-depth-card';
import { ResearchPlanLimitsCard } from '@/components/research/governance/research-plan-limits-card';
import { ResearchPricesCard } from '@/components/research/governance/research-prices-card';
import { ResearchProviderHealthCard } from '@/components/research/governance/research-provider-health-card';
import { useResearchGovernancePage } from '@/hooks/research/use-research-governance-page';

export default function ResearchGovernancePage(): React.ReactElement {
  const ctrl = useResearchGovernancePage();

  return (
    <div className="space-y-6">
      <PageHeader
        title={ctrl.t('researchGovernance.title')}
        description={ctrl.t('researchGovernance.description')}
      />
      {ctrl.isLoading ? <LoadingSpinner label={ctrl.t('common.loading')} /> : null}
      {ctrl.isError ? (
        <div
          role="alert"
          data-testid="research-governance-error"
          className="border-destructive/40 bg-destructive/10 text-destructive rounded border p-4 text-sm"
        >
          {ctrl.t('researchGovernance.loadFailed')}
        </div>
      ) : null}
      {ctrl.isLoading || ctrl.isError ? null : (
        <>
          <ResearchPlanLimitsCard t={ctrl.t} controller={ctrl.plans} />
          <ResearchDepthCard t={ctrl.t} controller={ctrl.settings} />
          <ResearchPricesCard t={ctrl.t} controller={ctrl.settings} />
        </>
      )}
      <DeepResearchAdminMovedCard />
      <ResearchCostCard t={ctrl.t} locale={ctrl.locale} controller={ctrl.costs} />
      <ResearchProviderHealthCard t={ctrl.t} locale={ctrl.locale} controller={ctrl.health} />
    </div>
  );
}
