import { LoadingSpinner } from '@/components/common/loading-spinner';
import { ResearchCostTable } from '@/components/research/governance/research-cost-table';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { RESEARCH_COST_WINDOWS } from '@/constants/research-governance.constants';
import { ResearchCostGroupBy } from '@/enums/research-governance.enum';
import type { ResearchCostCardProps } from '@/types/research-governance.types';
import { formatEstimatedUsd } from '@/utilities/research-governance.utility';

/** What research cost, per user or per Thread. */
export function ResearchCostCard({
  t,
  locale,
  controller,
}: ResearchCostCardProps): React.ReactElement {
  const { report } = controller;
  return (
    <Card data-testid="research-cost-card">
      <CardHeader>
        <CardTitle>{t('researchGovernance.costs.title')}</CardTitle>
        <CardDescription>{t('researchGovernance.costs.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          {Object.values(ResearchCostGroupBy).map((groupBy) => (
            <Button
              key={groupBy}
              variant={controller.groupBy === groupBy ? 'default' : 'outline'}
              aria-pressed={controller.groupBy === groupBy}
              data-testid={`research-cost-by-${groupBy}`}
              onClick={() => controller.setGroupBy(groupBy)}
            >
              {groupBy === ResearchCostGroupBy.USER
                ? t('researchGovernance.costs.byUser')
                : t('researchGovernance.costs.byThread')}
            </Button>
          ))}
          <div className="w-44">
            <Select
              name="researchCostWindow"
              value={String(controller.days)}
              onValueChange={(value) => controller.setDays(Number(value))}
            >
              <SelectTrigger aria-label={t('researchGovernance.costs.window')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RESEARCH_COST_WINDOWS.map((days) => (
                  <SelectItem key={days} value={String(days)}>
                    {t('researchGovernance.costs.lastDays', { days })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        {controller.isLoading ? <LoadingSpinner label={t('common.loading')} /> : null}
        {controller.isError ? (
          <p role="alert" className="text-destructive text-sm">
            {t('researchGovernance.costs.loadFailed')}
          </p>
        ) : null}
        {report === null ? null : (
          <>
            <p className="text-sm" data-testid="research-cost-totals">
              {t('researchGovernance.costs.totals', {
                runs: report.totals.runs,
                deepRuns: report.totals.deepRuns,
                searches: report.totals.searchCalls + report.totals.platformCalls,
                pages: report.totals.pageFetches,
                estimate: formatEstimatedUsd(report.totals.costMicroUsd, locale),
              })}
            </p>
            {report.pricesSet ? null : (
              <p className="text-muted-foreground text-sm" data-testid="research-cost-no-prices">
                {t('researchGovernance.costs.noPrices')}
              </p>
            )}
            <ResearchCostTable t={t} locale={locale} report={report} groupBy={controller.groupBy} />
          </>
        )}
      </CardContent>
    </Card>
  );
}
