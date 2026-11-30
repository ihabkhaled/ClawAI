import { FeatureAccessState } from '@claw/shared-types';
import type { ReactElement } from 'react';

import { FeatureAccessSelect } from '@/components/feature-access/feature-access-select';
import { PRODUCT_FEATURE_NAME_KEYS, PRODUCT_FEATURES } from '@/constants/feature-access.constants';
import { PLAN_THREAD_ALLOWANCE_LIMIT } from '@/constants/plan.constants';
import type { PlanFeatureAccessFieldsProps } from '@/types/plan.types';

import { PlanNullableLimitField } from './plan-nullable-limit-field';

/**
 * Per plan: each product feature enabled, locked (upgrade offer) or hidden, and how many Threads
 * the plan includes (ADR-242). The role must allow a feature too; administrators always can.
 */
export function PlanFeatureAccessFields({
  state,
  fieldErrors,
  setField,
  t,
}: PlanFeatureAccessFieldsProps): ReactElement {
  const threadError =
    fieldErrors.maxThreadGenerationsPerMonth ?? fieldErrors.maxThreadGenerationsLifetime;
  return (
    <fieldset
      className="border-border grid grid-cols-1 gap-4 rounded-lg border p-3"
      data-testid="plan-feature-access"
    >
      <legend className="px-1 text-sm font-semibold">{t('featureAccess.admin.planSection')}</legend>
      <p className="text-muted-foreground text-xs">{t('featureAccess.admin.planSectionHelp')}</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {PRODUCT_FEATURES.map((feature) => (
          <FeatureAccessSelect
            key={feature}
            id={`plan-feature-${feature}`}
            label={t(PRODUCT_FEATURE_NAME_KEYS[feature])}
            value={state.featureAccess[feature] ?? FeatureAccessState.ENABLED}
            onChange={(next) =>
              setField('featureAccess', { ...state.featureAccess, [feature]: next })
            }
            t={t}
          />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <PlanNullableLimitField
          id="plan-max-thread-generations-month"
          label={t('featureAccess.admin.threadsPerMonth')}
          value={state.maxThreadGenerationsPerMonth}
          max={PLAN_THREAD_ALLOWANCE_LIMIT}
          onChange={(next) => setField('maxThreadGenerationsPerMonth', next)}
          unlimitedLabel={t('featureAccess.admin.noCap')}
          placeholder={t('adminPlans.form.unlimitedPlaceholder')}
        />
        <PlanNullableLimitField
          id="plan-max-thread-generations-lifetime"
          label={t('featureAccess.admin.threadsLifetime')}
          value={state.maxThreadGenerationsLifetime}
          max={PLAN_THREAD_ALLOWANCE_LIMIT}
          onChange={(next) => setField('maxThreadGenerationsLifetime', next)}
          unlimitedLabel={t('featureAccess.admin.noCap')}
          placeholder={t('adminPlans.form.unlimitedPlaceholder')}
        />
      </div>
      <p className="text-muted-foreground text-xs">{t('featureAccess.admin.threadsHelp')}</p>
      {threadError === undefined ? null : (
        <p className="text-destructive text-xs" role="alert">
          {t(threadError)}
        </p>
      )}
    </fieldset>
  );
}
