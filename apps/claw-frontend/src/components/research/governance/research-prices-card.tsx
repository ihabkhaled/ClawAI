import { ResearchNumberField } from '@/components/research/governance/research-number-field';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useResearchProviderKinds } from '@/hooks/research/use-research-provider-kinds';
import type { ResearchSettingsCardProps } from '@/types/research-governance.types';

/** The admin's estimated price per call, and the one Save of the depth and price settings. */
export function ResearchPricesCard({
  t,
  controller,
}: ResearchSettingsCardProps): React.ReactElement | null {
  const { draft } = controller;
  const { kinds } = useResearchProviderKinds();
  if (draft === null) {
    return null;
  }
  return (
    <Card data-testid="research-prices-card">
      <CardHeader>
        <CardTitle>{t('researchGovernance.prices.title')}</CardTitle>
        <CardDescription>{t('researchGovernance.prices.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {kinds.map(({ kind }) => (
            <ResearchNumberField
              key={kind}
              id={`research-price-${kind}`}
              label={t('researchGovernance.prices.search', { provider: kind })}
              value={draft.searchPrices[kind] ?? ''}
              step="0.0001"
              min={0}
              onChange={(value) => controller.changeSearchPrice(kind, value)}
            />
          ))}
          <ResearchNumberField
            id="research-price-platform"
            label={t('researchGovernance.prices.platform')}
            value={draft.platformPrice}
            step="0.0001"
            min={0}
            onChange={(platformPrice) => controller.change({ platformPrice })}
          />
          <ResearchNumberField
            id="research-price-fetch"
            label={t('researchGovernance.prices.fetch')}
            value={draft.fetchPrice}
            step="0.0001"
            min={0}
            onChange={(fetchPrice) => controller.change({ fetchPrice })}
          />
          <ResearchNumberField
            id="research-price-extract"
            label={t('researchGovernance.prices.extract')}
            value={draft.extractPrice}
            step="0.0001"
            min={0}
            onChange={(extractPrice) => controller.change({ extractPrice })}
          />
          <ResearchNumberField
            id="research-claim-check-cap"
            label={t('researchGovernance.prices.claimCheckDailyCap')}
            value={draft.claimCheckDailyCap}
            step="0.01"
            min={0}
            onChange={(claimCheckDailyCap) => controller.change({ claimCheckDailyCap })}
          />
        </div>
        {controller.errorKey === null ? null : (
          <p
            role="alert"
            className="text-destructive text-sm"
            data-testid="research-settings-error"
          >
            {t(controller.errorKey)}
          </p>
        )}
        <Button
          data-testid="research-settings-save"
          onClick={controller.save}
          disabled={!controller.isDirty || controller.isSaving}
        >
          {controller.isSaving
            ? t('researchGovernance.saving')
            : t('researchGovernance.saveSettings')}
        </Button>
      </CardContent>
    </Card>
  );
}
