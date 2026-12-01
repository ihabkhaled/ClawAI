import { LoadingSpinner } from '@/components/common/loading-spinner';
import { OpenGrafanaButton } from '@/components/observability/open-grafana-button';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  RESEARCH_GOVERNANCE_CELL_CLASS,
  RESEARCH_GOVERNANCE_ROW_CLASS,
} from '@/constants/research-governance.constants';
import type { ResearchProviderHealthCardProps } from '@/types/research-governance.types';
import { formatFailureRate } from '@/utilities/research-governance.utility';

/** Search provider outcomes since the service started; the history is on the Grafana dashboard. */
export function ResearchProviderHealthCard({
  t,
  locale,
  controller,
}: ResearchProviderHealthCardProps): React.ReactElement {
  const providers = controller.report?.providers ?? [];
  return (
    <Card data-testid="research-health-card">
      <CardHeader>
        <CardTitle>{t('researchGovernance.health.title')}</CardTitle>
        <CardDescription>{t('researchGovernance.health.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={controller.refresh}>
            {t('researchGovernance.health.refresh')}
          </Button>
          <OpenGrafanaButton />
        </div>
        {controller.isLoading ? <LoadingSpinner label={t('common.loading')} /> : null}
        {controller.isError ? (
          <p role="alert" className="text-destructive text-sm">
            {t('researchGovernance.health.loadFailed')}
          </p>
        ) : null}
        {controller.report !== null && providers.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t('researchGovernance.health.empty')}</p>
        ) : null}
        {providers.length === 0 ? null : (
          <div className="touch:border-0 max-w-full overflow-x-auto rounded border">
            <table className="touch:block w-full text-sm" data-testid="research-health-table">
              <thead className="touch:hidden">
                <tr className="bg-muted/50 text-muted-foreground text-xs uppercase">
                  <th className="px-3 py-2 text-start">
                    {t('researchGovernance.health.col.name')}
                  </th>
                  <th className="px-3 py-2 text-start">
                    {t('researchGovernance.health.col.state')}
                  </th>
                  <th className="px-3 py-2 text-start">{t('researchGovernance.health.col.ok')}</th>
                  <th className="px-3 py-2 text-start">
                    {t('researchGovernance.health.col.failed')}
                  </th>
                  <th className="px-3 py-2 text-start">
                    {t('researchGovernance.health.col.timeout')}
                  </th>
                  <th className="px-3 py-2 text-start">
                    {t('researchGovernance.health.col.skipped')}
                  </th>
                  <th className="px-3 py-2 text-start">
                    {t('researchGovernance.health.col.failureRate')}
                  </th>
                </tr>
              </thead>
              <tbody className="touch:block touch:space-y-3">
                {providers.map((provider) => (
                  <tr
                    key={provider.id}
                    className={RESEARCH_GOVERNANCE_ROW_CLASS}
                    data-testid={`research-health-row-${provider.kind}`}
                  >
                    <td
                      data-label={t('researchGovernance.health.col.name')}
                      className={RESEARCH_GOVERNANCE_CELL_CLASS}
                    >
                      <span dir="auto">{provider.name}</span>
                    </td>
                    <td
                      data-label={t('researchGovernance.health.col.state')}
                      className={RESEARCH_GOVERNANCE_CELL_CLASS}
                    >
                      {provider.breakerOpen ? (
                        <Badge variant="destructive">
                          {t('researchGovernance.health.breakerOpen')}
                        </Badge>
                      ) : (
                        <Badge variant="secondary">
                          {provider.enabled
                            ? t('researchGovernance.health.on')
                            : t('researchGovernance.health.off')}
                        </Badge>
                      )}
                    </td>
                    <td
                      data-label={t('researchGovernance.health.col.ok')}
                      className={RESEARCH_GOVERNANCE_CELL_CLASS}
                    >
                      {provider.ok}
                    </td>
                    <td
                      data-label={t('researchGovernance.health.col.failed')}
                      className={RESEARCH_GOVERNANCE_CELL_CLASS}
                    >
                      {provider.failed}
                    </td>
                    <td
                      data-label={t('researchGovernance.health.col.timeout')}
                      className={RESEARCH_GOVERNANCE_CELL_CLASS}
                    >
                      {provider.timeout}
                    </td>
                    <td
                      data-label={t('researchGovernance.health.col.skipped')}
                      className={RESEARCH_GOVERNANCE_CELL_CLASS}
                    >
                      {provider.skipped}
                    </td>
                    <td
                      data-label={t('researchGovernance.health.col.failureRate')}
                      className={RESEARCH_GOVERNANCE_CELL_CLASS}
                    >
                      {provider.failureRate === null
                        ? t('researchGovernance.health.noCalls')
                        : formatFailureRate(provider.failureRate, locale)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
