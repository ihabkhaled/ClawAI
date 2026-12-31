import { Plus } from 'lucide-react';
import type { ReactElement } from 'react';

import { FeatureAccessSelect } from '@/components/feature-access/feature-access-select';
import { Button } from '@/components/ui/button';
import type { AdminPlanFeatureAccessRowProps } from '@/types/admin-feature-access.types';

/** One plan: its state, a save button, and whether the feature's policy has its own limits. */
export function AdminPlanFeatureAccessRow({
  row,
  featureName,
  t,
  onChoose,
  onSave,
  onAddMeters,
}: AdminPlanFeatureAccessRowProps): ReactElement {
  return (
    <li
      className="border-border @container rounded-lg border p-3"
      data-testid={`admin-plan-access-row-${row.slug}`}
    >
      <div className="grid grid-cols-1 gap-3 @xl:grid-cols-[minmax(0,1fr)_14rem_auto] @xl:items-end">
        <div className="min-w-0">
          <p className="text-sm font-semibold break-words">
            <bdi>{row.name}</bdi>
          </p>
          <p className="text-muted-foreground text-xs">
            {t(
              row.hasMeters ? 'featureAccess.admin.ownLimits' : 'featureAccess.admin.sharedLimits',
            )}
          </p>
          {row.hasMeters || onAddMeters === null ? null : (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="touch:min-h-11 mt-1 h-auto px-0"
              onClick={() => onAddMeters(row.slug)}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {t('featureAccess.admin.addLimits')}
            </Button>
          )}
        </div>
        <FeatureAccessSelect
          id={`admin-plan-access-${row.slug}`}
          label={t('featureAccess.admin.stateFor', { feature: featureName, plan: row.name })}
          value={row.value}
          onChange={(next) => onChoose(row.planId, next)}
          disabled={row.isSaving}
          t={t}
        />
        <Button
          type="button"
          className="touch:min-h-11"
          disabled={!row.isDirty || row.isSaving}
          isLoading={row.isSaving}
          onClick={() => onSave(row.planId)}
        >
          {t('common.save')}
        </Button>
      </div>
    </li>
  );
}
