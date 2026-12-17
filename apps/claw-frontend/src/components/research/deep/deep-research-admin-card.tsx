import { DeepResearchAdminPlanRow } from '@/components/research/deep/deep-research-admin-plan-row';
import { DeepResearchAdminSettings } from '@/components/research/deep/deep-research-admin-settings';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useDeepResearchAdmin } from '@/hooks/research/use-deep-research-admin';
import type { UseDeepResearchAdminReturn } from '@/types/deep-research.types';
import { formatEstimatedUsd } from '@/utilities/research-governance.utility';

/** The switch, the job limits and the per-plan size limits, on the Deep research settings page. */
export function DeepResearchAdminCard(): React.ReactElement {
  return <DeepResearchAdminCardView controller={useDeepResearchAdmin()} />;
}

/** The same card for a page that already holds the controller (the settings hub reads the same data). */
export function DeepResearchAdminCardView({
  controller: ctrl,
}: {
  controller: UseDeepResearchAdminReturn;
}): React.ReactElement {
  const { t, view } = ctrl;
  return (
    <Card data-testid="deep-research-admin-card">
      <CardHeader>
        <CardTitle>{t('deepResearch.admin.title')}</CardTitle>
        <CardDescription>{t('deepResearch.admin.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {ctrl.isError ? (
          <p role="alert" className="text-destructive text-sm">
            {t('deepResearch.admin.loadFailed')}
          </p>
        ) : null}
        {view === null ? null : (
          <p className="text-muted-foreground text-xs" data-testid="deep-admin-usage">
            {t('deepResearch.admin.usage', {
              active: view.usage.activeJobs,
              queued: view.usage.queuedJobs,
              today: view.usage.jobsToday,
              cost: formatEstimatedUsd(view.usage.monthCostMicroUsd, ctrl.locale),
            })}
          </p>
        )}
        {ctrl.draft === null ? null : (
          <DeepResearchAdminSettings controller={ctrl} draft={ctrl.draft} />
        )}
        <div className="space-y-3">
          <h3 className="text-sm font-semibold">{t('deepResearch.admin.plans')}</h3>
          <p className="text-muted-foreground text-xs">{t('deepResearch.admin.plansHint')}</p>
          <ul className="space-y-3">
            {ctrl.rows.map((row) => (
              <DeepResearchAdminPlanRow key={row.planSlug} controller={ctrl} row={row} />
            ))}
          </ul>
          {ctrl.addable.length === 0 ? null : (
            <div className="max-w-xs">
              <Select name="deepAddPlan" value="" onValueChange={ctrl.addPlan}>
                <SelectTrigger
                  data-testid="deep-plan-add"
                  aria-label={t('deepResearch.admin.addPlan')}
                >
                  <SelectValue placeholder={t('deepResearch.admin.addPlan')} />
                </SelectTrigger>
                <SelectContent>
                  {ctrl.addable.map((plan) => (
                    <SelectItem key={plan.slug} value={plan.slug}>
                      {plan.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
        {ctrl.errorKey === null ? null : (
          <p role="alert" className="text-destructive text-sm" data-testid="deep-admin-error">
            {t(ctrl.errorKey)}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
