import type { ReactElement } from 'react';

import { AdminPlanFeatureAccessRow } from '@/components/admin/feature-access/admin-plan-feature-access-row';
import { Button } from '@/components/ui/button';
import { PRODUCT_FEATURE_NAME_KEYS } from '@/constants/feature-access.constants';
import { useAdminPlanFeatureAccess } from '@/hooks/admin/feature-access/use-admin-plan-feature-access';
import type { AdminPlanFeatureAccessProps } from '@/types/admin-feature-access.types';

/** "Access by plan": enabled, locked with an upgrade offer, or hidden, per plan (ADR-242). */
export function AdminPlanFeatureAccess({
  feature,
  meteredSlugs,
  onAddMeters,
}: AdminPlanFeatureAccessProps): ReactElement {
  const access = useAdminPlanFeatureAccess({ feature, meteredSlugs });
  const { t } = access;
  const featureName = t(PRODUCT_FEATURE_NAME_KEYS[feature]);
  return (
    <section
      aria-labelledby={`admin-plan-access-${feature}`}
      className="flex flex-col gap-3"
      data-testid="admin-plan-access"
    >
      <div className="flex flex-col gap-1">
        <h2 id={`admin-plan-access-${feature}`} className="text-base font-semibold">
          {t('featureAccess.admin.byPlanTitle')}
        </h2>
        <p className="text-muted-foreground text-sm">{t('featureAccess.admin.byPlanHelp')}</p>
      </div>
      {access.canManagePlans ? null : (
        <p className="border-border rounded-lg border border-dashed p-3 text-sm" role="status">
          {t('featureAccess.admin.needsPlanPermission')}
        </p>
      )}
      {access.isLoading ? (
        <p className="text-muted-foreground text-sm">{t('common.loading')}</p>
      ) : null}
      {access.isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-3">
          <p className="text-destructive text-sm">{t('featureAccess.admin.loadError')}</p>
          <Button type="button" variant="outline" size="sm" onClick={access.retry}>
            {t('common.retry')}
          </Button>
        </div>
      ) : null}
      <ul className="grid grid-cols-1 gap-2">
        {access.rows.map((row) => (
          <AdminPlanFeatureAccessRow
            key={row.planId}
            row={row}
            featureName={featureName}
            t={t}
            onChoose={access.choose}
            onSave={access.save}
            onAddMeters={onAddMeters}
          />
        ))}
      </ul>
    </section>
  );
}
