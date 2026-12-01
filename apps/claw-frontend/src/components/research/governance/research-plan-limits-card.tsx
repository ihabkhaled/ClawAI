import { ResearchPlanLimitRow } from '@/components/research/governance/research-plan-limit-row';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { ResearchPlanLimitsCardProps } from '@/types/research-governance.types';

/** What each billing plan may research. A plan with no row gets the cap above and no deep level. */
export function ResearchPlanLimitsCard({
  t,
  controller,
}: ResearchPlanLimitsCardProps): React.ReactElement {
  return (
    <Card data-testid="research-plans-card">
      <CardHeader>
        <CardTitle>{t('researchGovernance.plans.title')}</CardTitle>
        <CardDescription>{t('researchGovernance.plans.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {controller.rows.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t('researchGovernance.plans.empty')}</p>
        ) : (
          <ul className="space-y-3">
            {controller.rows.map((row) => (
              <ResearchPlanLimitRow
                key={row.planSlug}
                t={t}
                row={row}
                onChange={controller.change}
                onSave={controller.save}
                onRemove={controller.remove}
              />
            ))}
          </ul>
        )}
        {controller.errorKey === null ? null : (
          <p role="alert" className="text-destructive text-sm" data-testid="research-plans-error">
            {t(controller.errorKey)}
          </p>
        )}
        {controller.canListPlans && controller.addable.length > 0 ? (
          <div className="max-w-xs">
            <Select name="researchAddPlan" value="" onValueChange={controller.add}>
              <SelectTrigger
                data-testid="research-plan-add"
                aria-label={t('researchGovernance.plans.add')}
              >
                <SelectValue placeholder={t('researchGovernance.plans.add')} />
              </SelectTrigger>
              <SelectContent>
                {controller.addable.map((plan) => (
                  <SelectItem key={plan.slug} value={plan.slug}>
                    {plan.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
        {controller.canListPlans ? null : (
          <p className="text-muted-foreground text-xs">
            {t('researchGovernance.plans.needsPlanAccess')}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
