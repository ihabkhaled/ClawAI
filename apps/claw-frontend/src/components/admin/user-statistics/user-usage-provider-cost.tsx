import type { ReactElement } from 'react';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { UserUsageProviderCostProps } from '@/types/admin-user-statistics.types';
import { formatMicroUsd } from '@/utilities/billing-dashboard.utility';

/**
 * This UTC month's real provider cost beside the plan's money ceiling.
 *
 * A missing ceiling is said in words: rendering it as 0.00 would read as "blocked".
 * Both figures arrive as decimal strings and are never parsed into floats.
 */
export function UserUsageProviderCost({
  providerCost,
  t,
  locale,
}: UserUsageProviderCostProps): ReactElement {
  const { spentMicroUsd, ceilingMicroUsd, planName } = providerCost;

  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold">{t('admin.userUsageCostHeading')}</h3>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardDescription>{t('admin.userUsageCostSpent')}</CardDescription>
            <CardTitle className="text-2xl break-words">
              {formatMicroUsd(spentMicroUsd, locale)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>{t('admin.userUsageCostCeiling')}</CardDescription>
            <CardTitle className="text-2xl break-words">
              {ceilingMicroUsd === null
                ? t('admin.userUsageCostNoCeiling')
                : formatMicroUsd(ceilingMicroUsd, locale)}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-muted-foreground text-xs">
              {planName === null
                ? t('admin.userUsageCostNoPlan')
                : t('admin.userUsageCostPlan', { plan: planName })}
            </p>
          </CardContent>
        </Card>
      </div>
      <p className="text-muted-foreground text-xs">{t('admin.userUsageCostNote')}</p>
    </section>
  );
}
